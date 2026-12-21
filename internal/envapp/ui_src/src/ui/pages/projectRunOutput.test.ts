import { expect, it } from 'vitest';
import { projectRunOutput } from './projectRunOutput';

const command = 'cat README.md && printf "one\ntwo"';
const entry = {command,exit_code:0,output:'**not prose**\n<script>\n'};
const start = 'Running in selected repository: ' + command + '\n';
const first = start + JSON.stringify(entry).replaceAll('&', '\\u0026') + '\n';

it('separates exact historical command pairs from the remaining report without deduplicating executions', () => {
  const second = {...entry, exit_code:1, output:''};
  const report = '## Report\n\n' + first;
  expect(projectRunOutput(first + start + JSON.stringify(second) + '\n' + report)).toEqual({commands:[entry,second], report, log:''});
  expect(projectRunOutput(first)).toEqual({commands:[entry],report:'',log:''});
});

it('does not interpret ordinary Markdown, embedded commands or JSON as a run protocol', () => {
  for (const report of ['**ready**', JSON.stringify(entry), '~~~sh\n' + first + '~~~']) {
    expect(projectRunOutput(report)).toEqual({commands:[],report,log:''});
  }
});

it('preserves interrupted and unrecognized records as literal log text', () => {
  for (const value of ['Exit code: 0\ntext', '{"command":', JSON.stringify({...entry,command:'other'}),
    JSON.stringify({...entry,extra:1}), JSON.stringify({...entry,exit_code:null}), JSON.stringify({...entry,output:1})]) {
    const log = start + value + '\n';
    expect(projectRunOutput(first + log)).toEqual({commands:[entry],report:'',log});
  }
});
