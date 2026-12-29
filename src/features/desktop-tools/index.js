// SPDX-License-Identifier: AGPL-3.0-or-later
// What the wheel does to the desktop: Focus, On top, Awake, Snip and Colour.
const { DesktopTools } = require('./desktop-tools');
const { takeSnip } = require('./snip');
const { pickColour } = require('./loupe.window');

module.exports = { DesktopTools, takeSnip, pickColour };
