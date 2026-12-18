import assert from 'node:assert/strict';
import test from 'node:test';
import { SEARCH_LOCATION, isChennaiIndia, matchesSearchLocation } from '../src/services/search-location.ts';

test('current search scope is Chennai, India and requires a confirmed city', () => {
  assert.equal(SEARCH_LOCATION, 'Chennai, India');
  for (const value of ['Chennai', 'Chennai, Tamil Nadu, India', 'Greater Chennai Area', 'Madras, IN']) assert.equal(isChennaiIndia(value), true);
  for (const value of ['Remote, India', 'Bengaluru, India', 'New York, USA', 'Location unspecified', 'Chennai, Tennessee, United States']) assert.equal(isChennaiIndia(value), false);
});
test('country searches support explicit country names and aliases',()=>{
 assert.equal(matchesSearchLocation('New York, US','United States'),true);
 assert.equal(matchesSearchLocation('London, UK','United Kingdom'),true);
 assert.equal(matchesSearchLocation('Berlin, Germany','India'),false);
});
