import * as path from 'path';
import { config } from 'dotenv';
import { type PlaywrightTestConfig, devices } from "@playwright/test";

config({ path: path.resolve(process.cwd(), '.env.local') });
config({ path: path.resolve(process.cwd(), '.env') });

const port = 3038;

const pwConfig: PlaywrightTestConfig = {
  testDir: "./e2e",
  retries: 0,
  timeout: 10 * 1000,
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: "firefox",
    headless: true,
    screenshot: "only-on-failure",
    // T3: RECORD_VIDEO=1 grava todos os testes (usado no vídeo de demonstração) e
    // SLOWMO=<ms> desacelera as ações para ficarem visíveis (ex.: com --headed).
    video: process.env.RECORD_VIDEO
      ? { mode: "on", size: { width: 1280, height: 720 } }
      : "on-first-retry",
    launchOptions: { slowMo: Number(process.env.SLOWMO || 0) },
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.js/ },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      dependencies: ['setup'],
    },
  ],
  webServer: {
    // Adaptação do fork: o original chamava `make start-dist ...`, que não existe no Windows.
    // `npm run start` com variáveis de ambiente tem o mesmo efeito e é multiplataforma.
    command: 'npm run start',
    env: {
      DATABASE_NAME: process.env.DATABASE_NAME + '_test',
      PORT: String(port),
      // O cálculo de dias úteis só fica correto com o servidor em UTC (como no CI
      // do projeto). No fuso America/Sao_Paulo, 04/03 a 06/03 vira "2 jours" (ver relatório).
      TZ: process.env.SERVER_TZ || 'UTC',
    },
    reuseExistingServer: !process.env.CI,
    url: `http://localhost:${port}`,
  },
};

export default pwConfig;
