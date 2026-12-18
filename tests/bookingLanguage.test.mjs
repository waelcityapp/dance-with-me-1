import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingLanguage, ticketLanguage } from '../shared/bookingLanguage.js';

test('confirmation counts Arabic and Latin letters, ignoring marks, numbers and punctuation',()=>{
  for(const [name,site,want] of [
    ['محمد أحمد','en','ar'],['Sára Mahmoud','ar','en'],['هَـانِي A','en','ar'],
    ['علي John','ar','en'],['أحمد Jo','en','ar'],['عــلِيّ 123 Ali','en','en'],
    ['علي Ali','ar','ar'],['١٢٣-٠','en','en'],['','ar','ar']
  ]) assert.equal(bookingLanguage(name,site),want,name);
});

test('saved choice survives site language changes, old bookings use their own name',()=>{
  for(const lang of ['ar','en']){
    const confirmationLanguage=bookingLanguage('علي Ali',lang);
    const site=lang==='ar'?'en':'ar';
    assert.equal(ticketLanguage({status:'approved',confirmationLanguage,userName:'علي Ali'},site),lang);
    assert.equal(ticketLanguage({status:'pending',confirmationLanguage},site),site);
    assert.equal(ticketLanguage({status:'approved',userName:'سارة'},site),'ar');
    assert.equal(ticketLanguage({status:'approved',userName:'Sara'},site),'en');
  }
});
