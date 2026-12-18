import test from 'node:test';
import assert from 'node:assert/strict';
import { specialCode } from '../shared/bookingSpecialCode.js';
import { tsImport } from 'tsx/esm/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('optional booking codes preserve leading zeroes and normalize Arabic digits', () => {
  for (const value of [null,undefined,'','   ']) assert.equal(specialCode(value),'');
  assert.equal(specialCode(' ٠٠١۰۵ '),'00105');
  assert.equal(specialCode('0'),'0');
  for (const value of ['12-3','1e4','1'.repeat(33),{},105]) assert.equal(specialCode(value),null);
});

test('only confirmed tickets with a separate code render a label', async () => {
  const {BookingSpecialCode} = await tsImport('../src/components/BookingSpecialCode.tsx',import.meta.url);
  const render = (status,code,lang='ar') => renderToStaticMarkup(createElement(BookingSpecialCode,{
    lang,booking:{status,specialCode:code,accessCode:'DWM-888',adminNotes:'105'}
  }));
  for (const status of ['pending','cancelled','rejected']) assert.equal(render(status,'105'),'');
  for (const code of [undefined,'','  ','not a code']) assert.equal(render('approved',code),'');
  assert.match(render('approved','00105'),/رقم الكود الخاص.*00105/);
  assert.match(render('approved','105','en'),/Special code number.*105/);
});
