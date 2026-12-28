/** Facts that are not tied to a single release. `since` is the version that added them. */

export interface Link {
  label: string;
  url: string;
}

export interface Article {
  since: string;
  title: string;
  url: string;
}

export const profile: { name: string; role: string; place: string; links: Link[] } = {
  name: 'Akshay Patil',
  role: 'Senior full-stack engineer, AI systems',
  place: 'Boston, MA',
  links: [
    { label: 'GitHub', url: 'https://github.com/akshayjpatil' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/akshay-j-patil' },
    { label: 'npm', url: 'https://www.npmjs.com/~akshayjpatil' },
  ],
};

export const articles: Article[] = [
  {
    since: '1.0.0',
    title: 'Claude Code vs LangChain vs Claude SDK: Do You Really Need a Framework?',
    url: 'https://medium.com/javascript-in-plain-english/claude-code-vs-langchain-vs-claude-sdk-do-you-really-need-a-framework-afbc1a40fd46',
  },
  {
    since: '1.0.0',
    title: 'Will Semantic Versioning Ever Run Out of Numbers?',
    url: 'https://medium.com/javascript-in-plain-english/will-semantic-versioning-ever-run-out-of-numbers-6b503e84151b',
  },
  {
    since: '1.0.0',
    title: 'Vibe Coding',
    url: 'https://medium.com/@akshayjpatil11/vibe-coding-a-boon-or-a-bane-in-the-age-of-ai-90ab65e4924d',
  },
  {
    since: '1.0.0',
    title: 'Blue-Green vs. Canary',
    url: 'https://medium.com/@akshayjpatil11/blue-green-vs-canary-deployments-which-one-is-safe-cd8fd976c62a',
  },
  {
    since: '1.0.0',
    title: 'TypeScript 7.0',
    url: 'https://medium.com/javascript-in-plain-english/typescript-7-0-smarter-faster-and-now-written-in-go-04ad7a3766a2',
  },
];
