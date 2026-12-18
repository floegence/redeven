import { expect, it } from 'vitest';
import { numbers, metric, width, type Counts } from './runUsage';
const fmt = numbers('en-US');
const total: Counts = { input:'1000',read:'810',write:'20',output:'40',ordinary:'170',execution:'0',recorded:true,covered:'1000',hits:'810' };
it('uses weighted amounts, including writes exactly once',()=>{
  expect(fmt.rate(total)).toBe('81.0%');
  expect(metric(total,'miss')).toBe('190');
  expect(fmt.rate({...total,cache_partial:true})).toBe('—');
  expect(fmt.rate({...total,read:'0'})).toBe('0.0%');
  expect(fmt.rate({...total,read:'0',input:'0'})).toBe('—');
  expect(width('1','0')).toBe('0%');
  expect(fmt.delta(total,{...total,input:'800'})).toBe('+25.0%');
  expect(fmt.points(total,{...total,read:'821'},'pp')).toBe('−1.1 pp');
});
it('preserves decimal integer precision and rounds only at display',()=>{
  const large = {...total,input:'9007199254740993',read:'9007199254740992'};
  expect(metric(large,'miss')).toBe('1');
  expect(fmt.count(large.input)).toBe('9,007,199,254,740,993');
  expect(fmt.rate({...total,input:'2000',read:'1'})).toBe('0.1%');
});
