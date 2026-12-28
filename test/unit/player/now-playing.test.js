// SPDX-License-Identifier: AGPL-3.0-or-later
// What the player shows of what Windows says: the song and where it is, when a new one is announced and when silence has lasted.
const { mock } = require('node:test');
const { NowPlaying } = require('../../../src/features/player/now-playing');
const { expect } = require('../../support/expect');
const finish = require('../../support/finish');

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const SONG = { app: 'Browser', exe: 'C:\\browser.exe', title: 'Slow Mornings', artist: 'Hana Mori', only: false, playing: true, at: 10, length: 200, previous: true, next: true, seek: true, volume: 0.8 };
const heard = [];
const start = () => {
  const playing = new NowPlaying();
  for (const event of ['change', 'song']) playing.on(event, () => heard.push(event));
  heard.length = 0;
  return playing;
};
const songs = () => heard.filter((event) => event === 'song').length;

console.log('a song');
let playing = start();
playing.take(null);
expect('nothing plays: that is said, and there is nothing to be here for', playing.view().title === 'Nothing is playing' && playing.view().kind === 'nothing' && !playing.here && heard.join() === 'change');
playing.take(SONG);
expect('a song is announced once', heard.join() === 'change,change,song' && playing.here);
mock.timers.tick(5000);
expect('between two reports its place goes on', playing.view().at === 15, String(playing.view().at));
playing.take({ ...SONG, at: 16, volume: 0.5 });
expect('another report of the same song is not a new one', songs() === 1 && playing.view().at === 16 && playing.view().volume === 0.5);
mock.timers.tick(300000);
expect('it does not go past its end', playing.view().at === 200);
playing.take({ ...SONG, playing: false, at: 40 });
mock.timers.tick(10000);
expect('paused it stays where it is', playing.view().at === 40);
playing.take({ ...SONG, at: 40 });
expect('and goes on without being announced again', songs() === 1);
playing.take({ ...SONG, title: 'Turning Gold' });
expect('the next one is', songs() === 2);
playing.take({ ...SONG, title: 'Evening', playing: false });
expect('one that does not play is not', songs() === 2);
playing.take({ ...SONG, title: '', artist: '' });
expect('without a title the program is named', playing.view().title === 'Browser' && playing.view().detail === '');
playing.take({ ...SONG, artist: '' });
expect('without an artist too', playing.view().title === 'Slow Mornings' && playing.view().detail === 'Browser');
playing.take({ app: 'Talk', exe: 'C:\\talk.exe', only: true, playing: true, volume: 0.4 });
expect('a program that only makes sound has its name and its volume', JSON.stringify(playing.view()) === '{"kind":"sound","title":"Talk","detail":"","playing":true,"volume":0.4}', JSON.stringify(playing.view()));

console.log('silence');
playing.take(null);
mock.timers.tick(59000);
expect('for a minute it stays', playing.here);
playing.take(SONG);
mock.timers.tick(120000);
expect('sound within the minute keeps it', playing.here);
playing.take({ ...SONG, playing: false });
heard.length = 0;
mock.timers.tick(60000);
expect('a minute after the last sound it goes, also with a song that is only paused', !playing.here && heard.join() === 'change');
playing.take({ ...SONG, playing: false, volume: 0.1 });
expect('a paused song does not bring it back', !playing.here);
playing.take(SONG);
expect('the next sound does', playing.here);

console.log('switched on');
playing = start();
playing.take({ ...SONG, playing: false });
expect('a song that waits is there to be played', playing.here && songs() === 0);
mock.timers.tick(60000);
expect('for a minute', !playing.here);
playing.take(SONG);
playing.clear();
mock.timers.tick(60000);
expect('switched off it forgets the song and says nothing more', !playing.here && playing.view().kind === 'nothing' && songs() === 1);

finish();
