import { expect, it } from 'vitest';
import { parseDatabaseURI, parseSSHConfig } from './projectAccess';

it('imports concrete SSH hosts, respects the first value and keeps key paths local', () => {
  expect(parseSSHConfig(`Host one
    HostName app.example.com
    User deploy
    Port=2222
    IdentityFile "~/.ssh/deploy key"
  Host two three
    HostName db.example.com
  Host *
    User team
    Port 22`)).toEqual([
    {alias:'one',host:'app.example.com',user:'deploy',port:2222,identity:'deploy key'},
    {alias:'two',host:'db.example.com',user:'team',port:22,identity:''},
    {alias:'three',host:'db.example.com',user:'team',port:22,identity:''},
  ]);
  for (const directive of ['Include path','Match all','ProxyJump jump','ProxyCommand external','LocalCommand external','HostName %h','Port 70000']) {
    expect(parseSSHConfig(`Host demo\n ${directive}`)).toEqual([]);
  }
});

it('parses database URIs locally without accepting implicit TLS downgrades or extra options', () => {
  expect(parseDatabaseURI('postgresql://dev:p%40ss%3Aword@[::1]:5433/notes?sslmode=verify-full')).toEqual({driver:'postgres',host:'::1',port:'5433',user:'dev',secret:'p@ss:word',database:'notes'});
  expect(parseDatabaseURI('mysql://demo@db.example.org/test')).toMatchObject({driver:'mysql',port:'3306',database:'test'});
  expect(parseDatabaseURI('rediss://:fixture@cache.example.org/2')).toMatchObject({driver:'redis',port:'6379',database:'2'});
  for (const uri of ['https://example.org','postgres://example.org/db?sslmode=disable','mysql://host/db?extra=true','redis://cache/bad','postgres://bad%xx@host/db']) {
    expect(parseDatabaseURI(uri)).toBeUndefined();
  }
});
