"""Run a real terminal test with isolated CLI settings and loopback model replies."""

import json
import os
import shlex
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import subprocess
import sys
import threading


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value))


def main():
    root = Path(os.environ['FLOEGENCE_TEST_RUN_DIR'])
    home, project = root / 'home', root / 'billing'
    project.mkdir()
    home.mkdir()
    env = {key: value for key, value in os.environ.items() if not key.startswith(('ANTHROPIC_', 'CLAUDE_', 'OPENAI_', 'CODEX_', 'OPENCODE_', 'PI_', 'AWS_', 'GOOGLE_', 'AZURE_', 'OTEL_'))}
    for key, directory in {'HOME': home, 'XDG_CONFIG_HOME': home / 'config', 'XDG_CACHE_HOME': home / 'cache', 'XDG_DATA_HOME': home / 'data', 'XDG_STATE_HOME': home / 'state', 'XDG_RUNTIME_DIR': home / 'runtime', 'CODEX_HOME': home / '.codex', 'CLAUDE_CONFIG_DIR': home / '.claude'}.items():
        directory.mkdir(mode=0o700, exist_ok=True)
        env[key] = str(directory)
    requests = []

    class Model(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            if self.path.split('?')[0].endswith('/responses'):
                naming = 'title' in body.get('text', {}).get('format', {}).get('schema', {}).get('properties', {})
                requests.append('codex-title' if naming else 'codex-turn')
                text = '{"title":"Copper fixture title"}' if naming else 'Reviewed.'
                message = dict(type='message', id='msg_local', role='assistant', content=[dict(type='output_text', text=text, annotations=[])], status='completed')
                response = dict(id='resp_local', object='response', model=body.get('model'), status='in_progress', output=[])
                frames = [('response.created', dict(response=response)), ('response.output_item.added', dict(output_index=0, item=message | dict(status='in_progress', content=[]))), ('response.output_text.delta', dict(output_index=0, content_index=0, item_id='msg_local', delta=text)), ('response.output_item.done', dict(output_index=0, item=message)), ('response.completed', dict(response=response | dict(status='completed', output=[message], usage=dict(input_tokens=2, output_tokens=2, total_tokens=4))))]
            elif self.path.split('?')[0].endswith('/messages'):
                naming = 'Name the conversation described' in json.dumps(body.get('system'))
                requests.append('claude-naming' if naming else 'claude-response')
                text = 'Reviewed'
                if naming:
                    assert not body.get('tools')
                    if 'red ledger' in json.dumps(body['messages']):
                        (project / 'naming-failed').touch()
                        self.send_error(403)
                        return
                    prompt = json.dumps(body['messages'], ensure_ascii=False)
                    if 'copper counter' in prompt:
                        text = json.dumps(dict(kind='topic', title='Copper inventory variance'))
                    elif '你好呀' in prompt:
                        text = json.dumps(dict(kind='opening', title='友好问候'), ensure_ascii=False)
                    else:
                        text = json.dumps(dict(kind='opening', title='Opening greeting'))
                message = dict(id='msg_local', type='message', role='assistant', model=body.get('model'), content=[], stop_reason=None, usage=dict(input_tokens=2, output_tokens=0))
                if not body.get('stream'):
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.end_headers()
                    self.wfile.write(json.dumps(message | dict(content=[dict(type='text', text=text)], stop_reason='end_turn')).encode())
                    return
                frames = [('message_start', dict(message=message)), ('content_block_start', dict(index=0, content_block=dict(type='text', text=''))), ('content_block_delta', dict(index=0, delta=dict(type='text_delta', text=text))), ('content_block_stop', dict(index=0)), ('message_delta', dict(delta=dict(stop_reason='end_turn'), usage=dict(output_tokens=2))), ('message_stop', {})]
                (project / 'claude-response').touch()
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for index, (event, fields) in enumerate(frames):
                self.wfile.write(f'event: {event}\ndata: {json.dumps(dict(type=event, sequence_number=index) | fields)}\n\n'.encode())

    server = ThreadingHTTPServer(('127.0.0.1', 0), Model)
    thread = threading.Thread(target=server.serve_forever)
    thread.start()
    port = server.server_port
    try:
        url = f'http://127.0.0.1:{port}'
        env.update(REDEVEN_TEST_TITLE_PROJECT=str(project), ANTHROPIC_BASE_URL=url, ANTHROPIC_API_KEY='sk-ant-local-test', CLAUDE_CODE_MAX_RETRIES='0', DISABLE_AUTOUPDATER='1', OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1')
        if env.get('REDEVEN_TEST_CLAUDE_NAMING') == '1':
            env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] = '1'
        write_json(home / '.codex/auth.json', {'OPENAI_API_KEY': 'sk-test-only'})
        (home / '.codex/config.toml').write_text(f'model="gpt-6-sol"\nmodel_provider="fixture"\n[model_providers.fixture]\nname="Fixture"\nbase_url="{url}/v1"\nwire_api="responses"\n[features]\ndaemon_auto_start=false\n[projects.{json.dumps(str(project))}]\ntrust_level="trusted"\n')
        write_json(home / '.claude/.claude.json', dict(hasCompletedOnboarding=True, theme='dark', customApiKeyResponses=dict(approved=[env['ANTHROPIC_API_KEY'][-20:]]), projects={str(project): dict(hasTrustDialogAccepted=True)}))
        driver = project / '.opencode/plugins/title-acceptance'
        if os.environ.get('REDEVEN_TEST_TITLE_LAUNCHER') == 'opencode':
            private_cli = home / 'bin/opencode'
            private_cli.parent.mkdir()
            private_cli.write_text('#!/bin/sh\nexec ' + shlex.quote(shutil.which('opencode')) + ' --standalone "$@"\n')
            private_cli.chmod(0o700)
            env['PATH'] = str(private_cli.parent) + os.pathsep + env['PATH']
            plugin = home / 'user-plugin'
            write_json(plugin / 'package.json', dict(name='user-plugin', version='1.0.0', type='module', exports={'./tui': './tui.js'}))
            (plugin / 'tui.js').write_text("import {writeFileSync} from 'node:fs'; export default {id:'acceptance.user',setup(ctx){writeFileSync(process.env.REDEVEN_TEST_TITLE_PROJECT+'/user-plugin-active',ctx.options.marker)}}")
            write_json(home / 'config/opencode/cli.json', dict(plugins=[dict(package=str(plugin), options=dict(marker='enabled'))]))
        write_json(driver / 'package.json', dict(name='title-acceptance', version='1.0.0', type='module', exports={'./tui': './tui.js'}))
        (driver / 'tui.js').write_text('''import {readFile} from 'node:fs/promises';
export default {id:'acceptance.route',setup(api){let last;const timer=setInterval(async()=>{try{
 const title=await readFile(process.env.REDEVEN_TEST_TITLE_PROJECT+'/route-request','utf8');if(title===last)return;last=title;
 if(title==='home')return api.ui.router.navigate({type:'home'});
 const session=await api.client.session.create({title});api.ui.router.navigate({type:'session',sessionID:session.id});
}catch{}},150);return()=>clearInterval(timer)}};''')
        result = subprocess.run(sys.argv[1:], env=env, timeout=240)
    finally:
        server.shutdown()
        thread.join()
        server.server_close()
        with socket.socket() as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(('127.0.0.1', port))
        agent = os.environ.get('REDEVEN_TEST_TITLE_AGENT', 'installed')
        launcher = os.environ.get('REDEVEN_TEST_TITLE_LAUNCHER', 'shell')
        write_json(Path(os.environ['FLOEGENCE_TEST_REPORTS']) / f'{launcher}-{agent}-provider.json', dict(requests=requests, releasedPort=port))
    if result.returncode == 0 and agent in ('codex', 'installed'):
        if not {'codex-title', 'codex-turn'}.issubset(requests):
            raise RuntimeError('Expected distinct Codex conversation and title requests')
    if result.returncode == 0 and env.get('REDEVEN_TEST_CLAUDE_NAMING') == '1':
        expected = 4 if launcher == 'claude' else 0
        if requests.count('claude-naming') != expected:
            raise RuntimeError(f'Expected {expected} Claude naming calls in {launcher}, got {requests}')
    return result.returncode


if __name__ == '__main__':
    sys.exit(main())
