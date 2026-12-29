# akshayjpatil.github.io

My open source projects, contributions and writing. It is a static site built with [Astro](https://astro.build) and hosted on GitHub Pages at <https://akshayjpatil.github.io>.

## Run it locally

You need Node 22.23.4 or newer.

```sh
npm install
npm run dev
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run check` | Type-check the project |
| `npm test` | Run the unit tests |
| `npm run build` | Build the site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm run test:e2e` | Run the browser tests |
| `npm run og` | Redraw `public/og.png`, the link preview image |
| `npm run poster` | Retake the still picture that shows while the game loads |

## Change what it says

All the text on the home page is in `src/data/profile.ts`: the name, the introduction, the links, the projects, the contributions and the articles. To add an entry, copy one that is there and change it. Lists appear in the order they are written.

After changing the name or the introduction, run `npm run og` to redraw the preview image.

The fighter jet game at the top of the home page is made with [three.js](https://threejs.org). It is drawn with WebGPU, or with WebGL 2 in browsers without it, and stays hidden if neither works. Computers without a graphics card get the plainer world in `src/jet/plain.ts`. The rules are in `src/lib/jet.ts`. The valley, the jets and everything else you see are made by the code in `src/jet/`, with no model or sound files. The still picture that shows while it loads is taken by `npm run poster`; run that again after changing how the opening scene looks.

Do not add a phone number or an email address anywhere in `src/` or `public/`.

## Deploy

Pushing to `main` tests, builds and publishes the site. Pull requests run the same tests without publishing.

GitHub Pages has to be set up once: in the repository, open Settings, then Pages, and set Source to "GitHub Actions".
