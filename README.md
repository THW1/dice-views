# Dice Views

A dice tray in the browser for tabletop role-playing and board games: pick dice, throw them, and get them sorted and summed.

**https://thw1.github.io/dice-views/**

- d4, d6, d8, d10, d12, d20 and d100, up to 30 dice in one throw
- Up to four colour groups, each with its own sum and modifier, for example attack and damage
- Exploding dice (`3d6!`), switched on per group: the highest value throws one more die, which flies in a throw of its own
- Keep the highest or lowest, hold dice and throw the rest again, leave single dice out of the sum
- Throw with a button, a swipe across the tray, or by shaking the phone
- Own dice with symbols on their sides: a small designer, sets saved as files or links, symbols are counted (`2[Courage]`)
- Written throws such as `2d20kh1+1d4+5; 2d6`, also as a link: `https://thw1.github.io/dice-views/#2d20kh1+5`
- Full screen with panels to flick in, and optional sounds that follow every hit of the simulation
- Three looks: classic, sci-fi and dungeon
- English and German, works offline after the first visit, sends nothing anywhere

## Is it fair?

Each value is drawn first with `crypto.getRandomValues()`, without favouring low numbers. The throw is then simulated without knowing the value, and the numbering of the die is turned beforehand by one of the die's own symmetries, so that the drawn value ends on top. How you swipe or shake changes only how the throw looks.

## Work on it

No build step: serve `site/` with any web server, for example `python3 -m http.server -d site`.

```
npm test                              rules, own dice, shapes, physics, shaking, sounds, looks, texts
python3 tools/test_page.py shots/     whole page in Chrome (needs Playwright), some minutes
tools/vendor.sh                       fetch three.js and Rapier again
```

Pushes to `main` are tested and published by GitHub Actions (Settings, Pages, Source: GitHub Actions).
The header of each file holds its decisions and constraints.

## Licence

MIT. Included: [three.js](https://threejs.org) (MIT) and [Rapier](https://rapier.rs) (Apache 2.0), see `site/vendor/`.
