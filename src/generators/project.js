/**
 * project.js: everything around the script that is needed to run it, so the
 * download works after installing its dependencies.
 */
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const PLAYWRIGHT_CONFIG = `import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: { ...devices['Desktop Chrome'], actionTimeout: 15_000, trace: 'retain-on-failure' }
});
`;

const cypressConfig = (secrets) => `const { defineConfig } = require('cypress');

module.exports = defineConfig({
  viewportWidth: 1280,
  viewportHeight: 720,
  e2e: { supportFile: false${secrets.length ? `,
    // Values come from CYPRESS_<name> environment variables.
    env: { ${secrets.map(name => `${name}: process.env.CYPRESS_${name}`).join(', ')} }` : ''} }
});
`;

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>recorded</groupId>
  <artifactId>recorded-test</artifactId>
  <version>1.0</version>
  <properties>
    <maven.compiler.release>11</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.seleniumhq.selenium</groupId>
      <artifactId>selenium-java</artifactId>
      <version>4.27.0</version>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.junit.jupiter</groupId>
      <artifactId>junit-jupiter</artifactId>
      <version>5.11.4</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.5.2</version>
      </plugin>
    </plugins>
  </build>
</project>
`;

const node = (script, devDependencies, extra = {}) => json({
  name: 'recorded-test', private: true, ...extra, scripts: { test: script }, devDependencies
});

const TS_CONFIG = (types) => json({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, lib: ['ES2022', 'DOM'], types }
});

/** Setup files, install command and run command per framework and language. */
const SETUPS = {
  playwright: (language) => ({
    files: {
      'package.json': node('playwright test', { '@playwright/test': '^1.49.0', ...(language === 'typescript' && { '@types/node': '^22.0.0' }) }, { type: 'module' }),
      [`playwright.config.${language === 'typescript' ? 'ts' : 'js'}`]: PLAYWRIGHT_CONFIG
    },
    install: 'npm install\nnpx playwright install chromium', run: 'npm test', ignore: 'node_modules/\ntest-results/\n'
  }),
  cypress: (language, secrets) => ({
    files: {
      'package.json': node('cypress run', { cypress: '>=15.10.0', ...(language === 'typescript' && { typescript: '^5.7.0' }) }),
      'cypress.config.js': cypressConfig(secrets),
      ...(language === 'typescript' && { 'tsconfig.json': TS_CONFIG(['cypress']) })
    },
    install: 'npm install', run: 'npm test', ignore: 'node_modules/\ncypress/screenshots/\ncypress/videos/\n', prefix: 'CYPRESS_'
  }),
  puppeteer: () => ({
    files: { 'package.json': node('node --test tests/*.test.js', { puppeteer: '^24.0.0' }) },
    install: 'npm install', run: 'npm test', ignore: 'node_modules/\n'
  }),
  selenium: (language) => (language === 'java'
    ? { files: { 'pom.xml': POM }, install: '', run: 'mvn test', ignore: 'target/\n' }
    : {
      // Without __init__.py, an installed package named "tests" would be found instead.
      files: { 'requirements.txt': 'selenium>=4.20\n', 'tests/__init__.py': '', 'pages/__init__.py': '' },
      install: 'python3 -m venv .venv\n. .venv/bin/activate\npip install -r requirements.txt',
      run: 'python -m unittest tests/test_recorded.py', ignore: '.venv/\n__pycache__/\n'
    })
};

function readme({ title, install, run, envNames, files, warnings, headless }) {
  const block = (code) => `\`\`\`sh\n${code}\n\`\`\``;
  return [
    `# ${title}`, '', 'Recorded with FlowScribe.', '',
    ...(install ? ['## Install', '', block(install), ''] : []),
    ...(envNames.length ? ['## Secrets', '', 'Sensitive values were not recorded. Set them first:', '',
      block(envNames.map(name => `export ${name}='...'`).join('\n')), ''] : []),
    ...(files.length ? ['## Files to upload', '', `Put these in \`test-files/\`: ${files.map(file => `\`${file}\``).join(', ')}. Only their names were recorded.`, ''] : []),
    '## Run', '', block(run), '',
    ...(headless ? ['Set `HEADLESS=1` to run without a visible browser.', ''] : []),
    ...(warnings.length ? ['## Check before you rely on it', '', ...warnings.map(text => `- ${text}`), ''] : [])
  ].join('\n');
}

/** @returns {Array<{path: string, code: string}>} the test first */
export function buildProject({ framework, language, title, script, secrets, uploads }) {
  const { files, install, run, ignore, prefix = '' } = SETUPS[framework](language, secrets);
  const envNames = secrets.map(name => prefix + name);
  return [
    { path: script.path, code: script.code },
    ...script.pages,
    ...Object.entries(files).map(([path, code]) => ({ path, code })),
    ...(envNames.length ? [{ path: '.env.example', code: `${envNames.map(name => `${name}=`).join('\n')}\n` }] : []),
    { path: '.gitignore', code: `${ignore}.env\n` },
    {
      path: 'README.md',
      code: readme({ title, install, run, envNames, files: uploads, warnings: script.warnings, headless: framework === 'selenium' })
    }
  ];
}
