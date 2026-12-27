# akshayjpatil.github.io

My portfolio, written as a software changelog: jobs are major releases, open source projects are minor releases and hobbies are patches. It is a static site built with [Astro](https://astro.build) and hosted on GitHub Pages at <https://akshayjpatil.github.io>.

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

## Add a job, project or hobby

Add one Markdown file to `src/content/releases/`, named after its version, such as `4.3.0.md`. The version number says what it is:

| Entry | Version | Example |
| --- | --- | --- |
| Job or degree | Major | `5.0.0.md` |
| Open source project | Minor | `4.3.0.md` |
| Hobby | Patch | `4.2.1.md` |

```markdown
---
version: "4.3.0"
when: "Month and year"
title: "Project name"
summary: "One sentence about it."
links:
  - label: "GitHub"
    url: "https://github.com/akshayjpatil"
---

- One detail per bullet.
```

Optional fields are `organization`, `location`, `links` and `image` (`src` and `alt`). A major release must also set `roleThen` and `placeThen`, which the header shows for that version.

Put an entry's image in `src/assets/` and refer to it from the entry as `../../assets/name.png`:

```yaml
image:
  src: "../../assets/name.png"
  alt: "What the image shows"
```

The preview image shows the latest version and role, so run `npm run og` after adding an entry.

Jobs, projects, skills and education also appear on the one-page résumé at `/resume/`. Hobbies do not. A test fails if the résumé no longer prints on one page.

Highlights, articles, skills and education are in `src/data/profile.ts`. The changes in the game at `/play/` are in `src/data/bumps.ts`.

The fighter jet game at the top of the home page is drawn with WebGPU and appears only in browsers that have it: its rules are in `src/lib/jet.ts` and its drawing code is in `src/jet/`.

Do not add a phone number or an email address anywhere in `src/` or `public/`.

## Deploy

Pushing to `main` tests, builds and publishes the site. Pull requests run the same tests without publishing.

GitHub Pages has to be set up once: in the repository, open Settings, then Pages, and set Source to "GitHub Actions".
