const { ensureImports } = require('../../src/utils/script-validator.js');

describe('ensureImports', () => {
  it('playwright: adds the import only when it is missing', () => {
    const body = "test('x', async ({ page }) => { await expect(page).toHaveURL('/'); });";
    const fixed = ensureImports(body, 'playwright');
    expect(fixed).toBe(`import { test, expect } from '@playwright/test';\n\n${body}`);
    expect(ensureImports(fixed, 'playwright')).toBe(fixed);
    const required = `const { test, expect } = require('@playwright/test');\n${body}`;
    expect(ensureImports(required, 'playwright')).toBe(required);
  });

  it('puppeteer: follows the module style of the script', () => {
    const body = 'const browser = await puppeteer.launch(); assert.ok(browser);';
    expect(ensureImports(body, 'puppeteer')).toMatch(/^const puppeteer = require\('puppeteer'\);\nconst assert = require\('assert'\);/);
    expect(ensureImports(`import puppeteer from 'puppeteer';\n${body}`, 'puppeteer')).toMatch(/^import assert from 'assert';\n\nimport puppeteer/);
  });

  it('selenium: adds just the missing Python imports, and leaves Java alone', () => {
    const body = 'from selenium import webdriver\n\ndef test_x():\n    d = webdriver.Chrome()\n    d.find_element(By.ID, "a")\n    re.search("a", "b")';
    expect(ensureImports(body, 'selenium')).toBe(`from selenium.webdriver.common.by import By\nimport re\n\n${body}`);
    const java = 'public class T { @Test void t() { driver.findElement(By.id("a")); } }';
    expect(ensureImports(java, 'selenium')).toBe(java);
  });

  it('cypress needs none', () => expect(ensureImports("cy.visit('/')", 'cypress')).toBe("cy.visit('/')"));
});
