import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const browserContext = { Math, Object };
browserContext.globalThis = browserContext;
vm.runInNewContext(readFileSync(new URL('../kai-tak/navigation.js', import.meta.url), 'utf8'), browserContext);
const { PARK_CENTER, PLAY_RADIUS_METERS, clampToPlayArea, distanceMeters, formatStatus } = browserContext.KaiTakNavigation;

test('Kai Tak park center stays unchanged inside the play area', () => {
  const [lon, lat] = clampToPlayArea(PARK_CENTER.longitude, PARK_CENTER.latitude);
  assert.equal(lon, PARK_CENTER.longitude);
  assert.equal(lat, PARK_CENTER.latitude);
});

test('play area clamps positions to a 3 km radial boundary', () => {
  const [lon, lat] = clampToPlayArea(PARK_CENTER.longitude + 0.06, PARK_CENTER.latitude);
  const distance = distanceMeters(PARK_CENTER.longitude, PARK_CENTER.latitude, lon, lat);
  assert.ok(Math.abs(distance - PLAY_RADIUS_METERS) < 1);
});

test('play area leaves positions within 3 km untouched', () => {
  const [lon, lat] = clampToPlayArea(PARK_CENTER.longitude + 0.01, PARK_CENTER.latitude);
  assert.equal(lon, PARK_CENTER.longitude + 0.01);
  assert.equal(lat, PARK_CENTER.latitude);
});

test('movement status reports mode and distance from the park', () => {
  assert.equal(formatStatus('fly', 0.456), 'Fly · 0.46 / 3.00 km from the park');
});

test('frame updates attach to a created scene without a viewer polling loop', () => {
  const appSource = readFileSync(new URL('../kai-tak/main.js', import.meta.url), 'utf8');
  assert.match(appSource, /viewer\.scene\.preUpdate\.addEventListener/);
  assert.doesNotMatch(appSource, /waitForViewer|requestAnimationFrame\(waitForViewer\)/);
});

test('non-finite positions fall back to the park center', () => {
  const [lon, lat] = clampToPlayArea(NaN, Infinity);
  assert.equal(lon, PARK_CENTER.longitude);
  assert.equal(lat, PARK_CENTER.latitude);
});

test('clampToPlayArea writes into a supplied output array', () => {
  const out = [0, 0];
  const result = clampToPlayArea(PARK_CENTER.longitude + 0.06, PARK_CENTER.latitude, undefined, undefined, out);
  assert.equal(result, out);
  assert.ok(Math.abs(distanceMeters(PARK_CENTER.longitude, PARK_CENTER.latitude, out[0], out[1]) - PLAY_RADIUS_METERS) < 1);
});

test('a missing API key stops the map before a viewer is created', () => {
  const appSource = readFileSync(new URL('../kai-tak/main.js', import.meta.url), 'utf8');
  assert.match(appSource, /if \(!hasKey\) \{[\s\S]*?return;[\s\S]*?new Cesium\.Viewer/);
});
