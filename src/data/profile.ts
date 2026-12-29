/** Everything written on the home page. Edit this file to change it. */

export interface Link {
  label: string;
  url: string;
}

export interface Project {
  name: string;
  summary: string;
  /** Which drawing in src/components/ProjectPicture.astro to show, if any. */
  picture?: 'stops' | 'crate' | 'planes' | 'repairs';
  links: Link[];
}

export interface Article {
  title: string;
  url: string;
}

export interface Profile {
  name: string;
  intro: string;
  links: Link[];
  /** The address of a public Credly profile. While empty, no certificates section is shown. */
  credlyUrl: string;
  /** The Web3Forms access key, which is safe to publish. While empty, no contact form is shown. */
  web3formsKey: string;
}

export const profile: Profile = {
  name: 'Akshay Patil',
  intro: 'Full-stack developer. TypeScript and Node.js.',
  links: [
    { label: 'GitHub', url: 'https://github.com/akshayjpatil' },
    { label: 'npm', url: 'https://www.npmjs.com/~akshayjpatil' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/akshay-j-patil' },
  ],
  credlyUrl: 'https://www.credly.com/users/akshay-j-patil',
  web3formsKey: '059e9308-9fd4-4567-94a9-956a8a3af73e',
};

export const projects: Project[] = [
  {
    name: 'tabstop',
    picture: 'stops',
    summary:
      'An accessibility agent that presses Tab through your page and reports what a keyboard user actually meets.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/tabstop' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/tabstop' },
    ],
  },
  {
    name: 'react-a11y-repairs',
    picture: 'repairs',
    summary:
      'An open dataset of 535 React components with accessibility bugs, each with a verified fix and tests.',
    links: [
      { label: 'Hugging Face', url: 'https://huggingface.co/datasets/Akshayjp11/react-a11y-repairs' },
    ],
  },
  {
    name: 'desckribe',
    picture: 'crate',
    summary: 'A command line tool that explains npm packages and helps you upgrade them.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/desckribe' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/desckribe' },
    ],
  },
  {
    name: 'storybook-addon-semantic-version',
    picture: 'planes',
    summary: 'A Storybook addon that runs old and new versions of a component side by side.',
    links: [
      { label: 'npm', url: 'https://www.npmjs.com/package/storybook-addon-semantic-version' },
      { label: 'GitHub', url: 'https://github.com/akshayjpatil/storybook-addon-semantic-version' },
    ],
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
