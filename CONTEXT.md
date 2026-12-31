# Project context: Dice Views
Verified-at: 3262d45

## Purpose
Dice tray in the browser for role-playing and board games: throw several dice, get them sorted and summed.
Static page on GitHub Pages, no build step, nothing is sent anywhere. Decisions live in the header of each file.

## Layout (load-bearing files only)
```
site/index.html      page, styles, security policy
site/app.js          state, controls, storage, links, one throw from tap to sum, full screen
site/core.js         rules: written throws, drawing values, keep, sums (no browser code)
site/sets.js         own dice: checks, packed form for storage, file and link (no browser code)
site/signs.js        draws symbols evenly, on the dice and in the page
site/editor.js       dialog with the designer of own dice
site/dom.js          helpers for page elements and copying links
site/shapes.js       geometry and numbering of the dice (no browser code)
site/throw.js        physics: computes a whole throw as a recording
site/tray.js         picture: tray, dice, playing a recording
site/skins.js        the looks: colours, surfaces, ornaments, light, page colours, recipes of the sounds
site/sound.js        computes and plays the sounds, one per hit of the recording
site/shake.js        shake detection, motion permission
site/texts.js        choice of language; site/lang/*.js = texts and manual
site/sw.js           offline use
site/vendor/         three.js (reduced) and Rapier, made by tools/vendor.sh
tools/test_*.js      automatic tests, also run on GitHub
tools/test_page.py   whole page in Chrome, run by hand
```

## Flow
1. Buttons change `groups` in app.js directly; text field, saved throw and link go through core.js::parse.
   Terms with own dice point to the dice of the set in use (app.js::tidyGroups). A set from a file or link is
   checked by sets.js::readSet and shown by editor.js::offer before it is added.
2. Roll, swipe (tray.js) or shake (shake.js) call app.js::roll.
3. core.js::draw draws all values, also those of dice set off by exploding ones.
4. app.js::playWaves, once per wave of exploding dice (normally one): throw.js::simulate computes the motion without
   knowing the values; tray.js::play turns the numbering of each die so that its value ends on top, and plays the
   recording; sound.js::throw plans its hits at the same moment.
5. core.js::evaluate sorts and sums; app.js shows the result once the dice have lined up.

## Relationships
Only links that the imports do not show:
- site/app.js::playWaves → site/throw.js::simulate → site/tray.js::play: dice are matched by order alone
- site/throw.js::simulate → site/sound.js::throw: `hits` with the kinds felt, wood, die
- site/core.js::draw → site/app.js::toggle, site/app.js::playWaves, site/tray.js::set: id, chain and wave of the dice
- site/editor.js::setView → site/app.js::tidyGroups: the designer changes the dice that throws point to, in place
- site/sets.js::pack, site/sets.js::readSet: form of stored sets, files and links in the hands of users; version 1 must stay readable
- site/core.js::MAX_THROWN → site/tray.js::shelfDepth: the limit leaves just enough depth for the last wave
- site/signs.js::sign → site/index.html: class sign must name the font that signs.js measures
- site/app.js::keep → site/app.js::takeOver: several tabs share one storage
- site/app.js::cover → site/tray.js::setFrame, site/tray.js::setPanel: heights in px of the bars in site/index.html
- site/app.js::useSkin → site/tray.js::setSkin, site/sound.js::setSkin, site/index.html: one skin for picture, sound and page (custom properties)
- site/skins.js::SKINS → site/lang/en.js, site/lang/de.js: names of the skins, keys skin_<id>
- site/index.html, site/app.js → site/lang/en.js, site/lang/de.js: keys in data-t, data-label and t()
- tools/vendor.sh → site/tray.js: parts of three.js that may be used
- tools/number_faces.js → site/shapes.js::NUMBERS
- .github/workflows/pages.yml → site/index.html, site/*.js, site/sw.js::VERSION: puts the commit into addresses
- .github/workflows/pages.yml → tools/test_page.py: the test runs the same replacement lines

## Run and test
```
python3 -m http.server -d site        look at the page (no offline use, no shaking on a phone without https)
npm test                              about a minute
python3 tools/test_page.py shots/     some minutes; needs Playwright, Pillow and Chrome
```
A push to main publishes if the automatic tests pass. If only the deploy step fails, running it again usually helps.

## Conventions
- Plain ES modules, no framework. Import paths in single quotes with `./` and `.js` (the deployment relies on it)
- Lengths in cm, y up, viewer at +z; px only in site/index.html, app.js::cover and tray.js::setFrame, tray.js::setPanel
- Errors for the user are core.js::Problem with a text key (sets.js::BadSet for sets); every text exists in all languages
- A new look = one object in site/skins.js::SKINS plus its name in all languages; sizes and behaviour stay the same
- A new file in site/ also goes into FILES in site/sw.js (tested)

## Known limitations
- Hops with many dice, accepted: header of site/throw.js
- Shake thresholds: header of site/shake.js
- Two tabs in use at once: block at site/app.js::takeOver; refused storage: header of site/app.js
- Digits as symbols, names of colours: header of site/editor.js; symbols on the d4: header of site/signs.js
- No test in Safari: header of tools/test_page.py
