/** Facts that are not tied to a single release. `since` is the version that added them. */

export interface Link {
  label: string;
  url: string;
}

export interface Highlight {
  since: string;
  text: string;
}

export interface Article {
  since: string;
  title: string;
  url: string;
}

export interface SkillGroup {
  label: string;
  items: string[];
}

export interface Education {
  /** The major release that covers the degree. Every other major is a job. */
  since: string;
  degree: string;
  school: string;
  place: string;
  when: string;
}

export const profile: { name: string; links: Link[] } = {
  name: 'Akshay Patil',
  links: [
    { label: 'GitHub', url: 'https://github.com/akshayjpatil' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/akshay-j-patil' },
    { label: 'npm', url: 'https://www.npmjs.com/package/storybook-addon-semantic-version' },
  ],
};

export const highlights: Highlight[] = [
  { since: '4.0.0', text: 'Cut AI spending by 40% with a shared prompt library' },
  { since: '3.0.0', text: 'Launched an insurance site in all 50 states in 3 months' },
  { since: '3.0.0', text: 'Made pages start loading 60% faster' },
  { since: '3.0.0', text: 'Cut customer-facing incidents by 80%' },
];

export const articles: Article[] = [
  {
    since: '4.0.0',
    title: 'Claude Code vs LangChain vs Claude SDK: Do You Really Need a Framework?',
    url: 'https://medium.com/javascript-in-plain-english/claude-code-vs-langchain-vs-claude-sdk-do-you-really-need-a-framework-afbc1a40fd46',
  },
  {
    since: '4.0.0',
    title: 'Will Semantic Versioning Ever Run Out of Numbers?',
    url: 'https://medium.com/javascript-in-plain-english/will-semantic-versioning-ever-run-out-of-numbers-6b503e84151b',
  },
  {
    since: '4.0.0',
    title: 'Vibe Coding',
    url: 'https://medium.com/@akshayjpatil11/vibe-coding-a-boon-or-a-bane-in-the-age-of-ai-90ab65e4924d',
  },
  {
    since: '4.0.0',
    title: 'Blue-Green vs. Canary',
    url: 'https://medium.com/@akshayjpatil11/blue-green-vs-canary-deployments-which-one-is-safe-cd8fd976c62a',
  },
  {
    since: '4.0.0',
    title: 'TypeScript 7.0',
    url: 'https://medium.com/javascript-in-plain-english/typescript-7-0-smarter-faster-and-now-written-in-go-04ad7a3766a2',
  },
];

export const skills: SkillGroup[] = [
  {
    label: 'Languages and frameworks',
    items: ['TypeScript', 'JavaScript', 'Python', 'React', 'Next.js', 'Node.js', 'Express', 'Spring Boot'],
  },
  {
    label: 'AI',
    items: [
      'Claude API',
      'Anthropic SDK',
      'OpenAI Agents SDK',
      'LangGraph',
      'prompt engineering',
      'prompt caching',
      'agent orchestration',
    ],
  },
  {
    label: 'Platform and data',
    items: [
      'AWS',
      'Docker',
      'Kubernetes',
      'Redis',
      'DynamoDB',
      'PostgreSQL',
      'OAuth 2.0',
      'JWT',
      'GitLab CI/CD',
      'SAST',
      'SCA',
      'Jira',
      'GitHub Actions',
      'Datadog',
      'Git',
    ],
  },
  {
    label: 'Testing',
    items: ['Jest', 'Playwright', 'Storybook', 'accessibility testing'],
  },
];

export const education: Education = {
  since: '1.0.0',
  degree: 'Master of Science in Computer Science',
  school: 'Pace University, Seidenberg School of Computer Science',
  place: 'New York City',
  when: '2017 to 2018',
};

export const resumeSummary =
  'Senior full-stack engineer with 6+ years building websites and AI-powered tools people use every day.';
