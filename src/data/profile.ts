/** Everything written on the home page. Edit this file to change it. */

export interface Link {
  label: string;
  url: string;
}

export interface Project {
  name: string;
  summary: string;
  links: Link[];
}

export interface Contribution {
  /** The project it was made to, as "owner/name" on GitHub. */
  repo: string;
  /** The pull request's number. */
  pull: number;
  summary: string;
  year?: number;
  status: 'Merged' | 'Open';
}

export interface Article {
  title: string;
  url: string;
}

export const profile: { name: string; intro: string; links: Link[] } = {
  name: 'Akshay Patil',
  intro: 'Full-stack developer. TypeScript and Node.js.',
  links: [
    { label: 'GitHub', url: 'https://github.com/akshayjpatil' },
    { label: 'npm', url: 'https://www.npmjs.com/~akshayjpatil' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/akshay-j-patil' },
  ],
};

export const projects: Project[] = [
  {
    name: 'tabstop',
    summary:
      'An accessibility agent that presses Tab through your page and reports what a keyboard user actually meets.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/tabstop' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/tabstop' },
    ],
  },
  {
    name: 'desckribe',
    summary: 'A command line tool that explains npm packages and helps you upgrade them.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/desckribe' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/desckribe' },
    ],
  },
  {
    name: 'storybook-addon-semantic-version',
    summary: 'A Storybook addon that runs old and new versions of a component side by side.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/storybook-addon-semantic-version' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/storybook-addon-semantic-version' },
    ],
  },
];

/** Pull requests to other people's projects, newest first. */
export const contributions: Contribution[] = [
  {
    repo: 'JuliusBrussee/caveman',
    pull: 1641,
    summary: 'Detects the Antigravity CLI during install.',
    year: 2026,
    status: 'Open',
  },
  {
    repo: 'storybookjs/react-inspector',
    pull: 212,
    summary: 'Shows shadow root content under its host element.',
    year: 2026,
    status: 'Open',
  },
  {
    repo: 'JuliusBrussee/caveman',
    pull: 35,
    summary: 'Bundled caveman-compress as the /caveman:compress skill.',
    year: 2026,
    status: 'Merged',
  },
  {
    repo: 'hagopj13/node-express-boilerplate',
    pull: 12,
    summary: 'Added Swagger UI support with swagger-jsdoc.',
    year: 2020,
    status: 'Merged',
  },
  {
    repo: 'android/codelab-android-room-with-a-view',
    pull: 26,
    summary: 'Fixed a spelling mistake in build.gradle.',
    year: 2019,
    status: 'Merged',
  },
  {
    repo: 'googlecodelabs/tools',
    pull: 348,
    summary: 'Fixed a broken sample view link.',
    year: 2019,
    status: 'Merged',
  },
  {
    repo: 'paceuniversity/courses',
    pull: 286,
    summary: 'Updated the README.',
    year: 2017,
    status: 'Merged',
  },
];

export const articles: Article[] = [
  {
    title: 'Claude Code vs LangChain vs Claude SDK: Do You Really Need a Framework?',
    url: 'https://medium.com/javascript-in-plain-english/claude-code-vs-langchain-vs-claude-sdk-do-you-really-need-a-framework-afbc1a40fd46',
  },
  {
    title: 'Will Semantic Versioning Ever Run Out of Numbers?',
    url: 'https://medium.com/javascript-in-plain-english/will-semantic-versioning-ever-run-out-of-numbers-6b503e84151b',
  },
  {
    title: 'Vibe Coding',
    url: 'https://medium.com/@akshayjpatil11/vibe-coding-a-boon-or-a-bane-in-the-age-of-ai-90ab65e4924d',
  },
  {
    title: 'Blue-Green vs. Canary',
    url: 'https://medium.com/@akshayjpatil11/blue-green-vs-canary-deployments-which-one-is-safe-cd8fd976c62a',
  },
  {
    title: 'TypeScript 7.0',
    url: 'https://medium.com/javascript-in-plain-english/typescript-7-0-smarter-faster-and-now-written-in-go-04ad7a3766a2',
  },
];
