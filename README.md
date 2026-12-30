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

All the text on the home page is in `src/data/profile.ts`: the name, the introduction, the links, the projects and the articles. To add an entry, copy one that is there and change it. Lists appear in the order they are written.

After changing the name or the introduction, run `npm run og` to redraw the preview image.

### Contributions

The page lists my pull requests to other people's public projects from the last 24 months, open and merged. The build gets them from GitHub when `GITHUB_TOKEN` is set, as it is in the workflow. Without a token, or if GitHub cannot be reached, it uses the saved copy in `src/data/contributions.json`. The rules are in `src/lib/contributions.ts`.

### Certificates and the contact form

Both stay off the page until their value is set in `src/data/profile.ts`:

- `credlyUrl`: the address of your public Credly profile, such as `https://www.credly.com/users/your-name`.
- `web3formsKey`: an access key from <https://web3forms.com>. Enter the address that should get the messages there, and the key arrives by email. The key is safe to publish. The address is not, so it is kept only by Web3Forms.

After setting the key and publishing, send yourself one message from the page to check that it arrives.

### The games

A visitor picks one of two games at the top of the home page. The fighter jet game comes first. It is made with [three.js](https://threejs.org). It is drawn with WebGPU, or with WebGL 2 in browsers without it, and stays hidden if neither works. Computers without a graphics card get the plainer world in `src/jet/plain.ts`. The rules are in `src/lib/jet.ts`. The valley, the jets and everything else you see are made by the code in `src/jet/`, with no model or sound files. The still picture that shows while it loads is taken by `npm run poster`; run that again after changing how the opening scene looks.

Beacon Isle is a free-roaming game on an island, and is loaded only once it is picked. The rules are in `src/lib/isle.ts`, and the island, the soldier and the creatures are made by the code in `src/isle/`. What the two games have in common is in `src/stage/`: full screen, pausing, the keys, keeping up with a slow graphics card, and getting over a lost one.

Do not add a phone number or an email address anywhere in `src/` or `public/`.

## Deploy

Pushing to `main` tests, builds and publishes the site. The same runs once a day, to bring the contributions up to date, and whenever you start the workflow by hand from the Actions tab. GitHub pauses the daily run after 60 days without a change to the repository, and the Actions tab has a button to turn it back on. Pull requests run the same tests without publishing.

GitHub Pages has to be set up once: in the repository, open Settings, then Pages, and set Source to "GitHub Actions".
