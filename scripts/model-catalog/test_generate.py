import copy
import importlib.util
import json
import pathlib
import unittest
import sys
sys.dont_write_bytecode = True

DIRECTORY = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('catalog_generator', DIRECTORY / 'generate.py')
generator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)


class SearchDeclarationTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((DIRECTORY / 'upstream.json').read_text())
        self.rules = json.loads((DIRECTORY / 'overrides.json').read_text())

    def test_new_model_requires_search_review(self):
        model = copy.deepcopy(self.data['providers']['openai']['gpt-5.5'])
        model['id'] = 'future-agent'
        self.data['providers']['openai']['future-agent'] = model
        with self.assertRaisesRegex(ValueError, 'missing reviewed web search declaration'):
            generator.generate(self.data, self.rules)

    def test_invalid_search_declarations_fail(self):
        for patch in [{'mode': 'unknown'}, {'mode': 'kimi_builtin'}, {'source_urls': []},
                      {'source_checked_at': 'invalid'}, {'status': 'unknown'}]:
            with self.subTest(patch=patch):
                rules = copy.deepcopy(self.rules)
                group = next(g for g in rules['web_search'] if g['provider'] == 'openai')
                group.update(patch)
                with self.assertRaises((ValueError, KeyError)):
                    generator.generate(self.data, rules)

    def test_complete_catalog_and_preserved_snapshot_models(self):
        generated = generator.generate(self.data, self.rules)
        for provider, models in generated['providers'].items():
            for model in models:
                wire = model.get('wire_model_name', model['model_name'])
                if provider != 'deepseek':
                    self.assertIn(provider + '/' + wire, generated['web_search'])
        self.assertFalse(any(key.startswith('deepseek/') for key in generated['web_search']))
        self.assertEqual(generated['web_search']['qwen/qwen3.6-plus-2026-04-02']['status'], 'supported')

    def test_scoped_refresh_preserves_other_reviews_and_tracks_provenance(self):
        incoming = copy.deepcopy(self.data)
        incoming['sha256'] = 'refreshed-source'
        incoming['providers']['openai'] = {}
        incoming['providers']['moonshot']['future-kimi'] = {'id': 'future-kimi'}
        actual = generator.refresh_providers(self.data, incoming, ['moonshot', 'kimi_code'])
        self.assertEqual(actual['providers']['openai'], self.data['providers']['openai'])
        self.assertEqual(actual['sha256'], self.data['sha256'])
        self.assertIn('future-kimi', actual['providers']['moonshot'])
        self.assertNotIn('future-kimi', self.data['providers']['moonshot'])
        self.assertEqual(actual['provider_sources']['moonshot']['sha256'], 'refreshed-source')
        actual['providers']['moonshot']['future-kimi']['id'] = 'changed'
        self.assertEqual(incoming['providers']['moonshot']['future-kimi']['id'], 'future-kimi')

    def test_kimi_review_dates_and_subscription_limits(self):
        actual = generator.generate(self.data, self.rules)
        self.assertEqual(actual.get('provider_sources'), self.data.get('provider_sources'))
        for provider in ['moonshot', 'kimi_code']:
            for model in actual['providers'][provider]:
                self.assertEqual(model['reasoning_capability']['source_checked_at'], self.rules['checked_at'])
        subscription = {model['model_name']: model for model in actual['providers']['kimi_code']}
        self.assertEqual(len(subscription), 6)
        self.assertEqual(subscription['kimi-for-coding-highspeed']['display_name'], 'Kimi K2.7 Code Highspeed')
        self.assertEqual(subscription['kimi-for-coding']['display_name'], 'Kimi K2.8 Preview')
        self.assertEqual(subscription['k3.1-pro']['context_window'], 262144)
        self.assertFalse(subscription['k3.1-pro']['reasoning_capability']['disable_supported'])
        self.assertEqual(subscription['k3.1-pro']['reasoning_capability']['supported_levels'], ['low', 'high', 'max'])
        self.assertEqual(subscription['k3.1-pro']['reasoning_capability']['default_level'], 'high')
        self.assertEqual(subscription['k3.1-pro-highspeed']['reasoning_capability']['default_level'], 'high')

    def test_google_reasoning_uses_interactions_shapes(self):
        generated = generator.generate(self.data, self.rules)
        models = {model['model_name']: model for model in generated['providers']['google']}
        self.assertEqual(models['gemini-3.8-flash']['reasoning_capability']['wire_shape'], 'google_interactions_thinking_level')
        older = models['gemini-2.5-flash-lite']['reasoning_capability']
        self.assertEqual(older['kind'], 'always_on')
        self.assertEqual(older['wire_shape'], 'google_interactions_default')
        self.assertNotIn('budget', older)

    def test_flash_follows_upstream_revision_before_legacy_aliases(self):
        upstream = self.data['providers']['deepseek']['deepseek-flash']
        upstream['name'] = 'Flash next revision'
        models = generator.generate(self.data, self.rules)['providers']['deepseek']
        self.assertEqual(models[0]['model_name'], 'deepseek-flash')
        self.assertEqual(models[0]['display_name'], upstream['name'])
        for alias in ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']:
            entry = next(m for m in models if m['model_name'] == alias)
            for field in ['context_window', 'max_output_tokens', 'input_modalities']:
                self.assertEqual(entry[field], models[0][field])

    def test_deepseek_review_is_owned_upstream(self):
        self.assertFalse(any(g['provider'] == 'deepseek' for g in self.rules['web_search']))


if __name__ == '__main__':
    unittest.main()
