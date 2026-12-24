// SPDX-License-Identifier: AGPL-3.0-or-later
// Looking up towns by name and by coordinates.   node test/unit/image-editor/places.test.js
const { near, search, coordinates } = require('../../../src/features/image-editor/places');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

const close = (a, b) => !!a && Math.abs(a.lat - b[0]) < 0.001 && Math.abs(a.lon - b[1]) < 0.001;
const KL = [3.139, 101.687];

for (const text of ['3.139, 101.687', '3.139 101.687', '3.139° N, 101.687° E', '3.139N 101.687E', 'N 3.139, E 101.687', '3°08\'20.4"N 101°41\'13.2"E', '3° 8′ 20.4″ N, 101° 41′ 13.2″ E', ' 3.139,101.687 ']) expect(`${text} is a point`, close(coordinates(text), KL), JSON.stringify(coordinates(text)));
expect('south and west are below zero, by letter or by sign', close(coordinates('33.8688 S, 70.5 W'), [-33.8688, -70.5]) && close(coordinates('-33.8688, -70.5'), [-33.8688, -70.5]));
for (const text of ['91, 0', '0, 181', '3.139', 'Kuala Lumpur', '3.139 E, 101.687 N', '1, 2, 3', '']) expect(`"${text}" is not`, coordinates(text) === null, JSON.stringify(coordinates(text)));

const first = (text) => search(text)[0]?.name;
expect('a town is found by the start of its name, the largest first', first('kuala lum') === 'Kuala Lumpur, Malaysia' && first('paris') === 'Paris, France', `${first('kuala lum')} ${first('paris')}`);
expect('with or without its accents', first('Łódź') === 'Łódź, Poland' && first('lodz') === 'Łódź, Poland' && first('sao paulo') === 'São Paulo, Brazil', first('lodz'));
expect('a comma narrows it down', first('paris, united states')?.endsWith('United States') && search('springfield, miss')[0]?.area === 'Missouri, United States', JSON.stringify(search('springfield, miss')[0]));
expect('at most six, each once', search('san').length === 6 && new Set(search('san').map((one) => `${one.lat} ${one.lon}`)).size === 6);
expect('the last town in the list is found, and a middle of a name is not', search('zy').length > 0 && first('umpur') === undefined);
expect('one letter, nothing and nonsense find nothing', ['k', '', ' , ', 'qqqqqq', null, 'x'.repeat(300)].every((text) => search(text).length === 0));
expect('coordinates give the town they are near', search('3.2, 101.6')[0]?.name.endsWith(', Malaysia') && close(search('3.2, 101.6')[0], [3.2, 101.6]));

const town = search('reykjavik')[0];
expect('a point in a town has its name, one beside it has Near', near(town.lat, town.lon) === 'Reykjavík, Iceland' && near(town.lat + 0.02, town.lon - 0.05).startsWith('Near '), near(town.lat + 0.02, town.lon - 0.05));
expect('across the date line', near(-16.8, -179.99).endsWith('Fiji'), near(-16.8, -179.99));
expect('in the middle of an ocean there is none', near(-40, -120) === '');
const started = performance.now();
for (let i = 0; i < 50; i++) { near(i, i); search('sa'); }
expect('a look-up is quick', (performance.now() - started) / 100 < 40, `${((performance.now() - started) / 100).toFixed(1)} ms`);
finish();
