/**
 * selenium-java.js: Selenium 4 with JUnit 5, Java 11 or newer.
 */
import { renderAssertions } from '../utils/panel-assertions.js';
import { dq, pascal } from './emit-utils.js';
import { KEY_NAMES, PICKED, walkSteps } from './selenium.js';

const text = ({ secret, value }) => (secret ? `secret(${dq(secret)})` : dq(value));
const keys = (key) => key.split('+').map(part => `Keys.${part === 'Shift' ? 'SHIFT' : KEY_NAMES[part]}`).join(', ');
const chain = (at, method) => `act(${at}, e -> new Actions(driver).${method}(e).perform());`;

const ACTIONS = {
  click: (_, at) => `act(${at}, e -> e.click());`,
  dblclick: (_, at) => chain(at, 'doubleClick'),
  rightclick: (_, at) => chain(at, 'contextClick'),
  hover: (_, at) => chain(at, 'moveToElement'),
  fill: (step, at) => (PICKED.has(step.target.type) ? `setValue(${at}, ${text(step)});` : `fill(${at}, ${text(step)});`),
  check: ({ checked }, at) => `act(${at}, e -> { if (e.isSelected() != ${checked}) e.click(); });`,
  select: ({ target, values, labels }, at) => {
    const [method, options] = values.every(Boolean) ? ['selectByValue', values] : ['selectByVisibleText', labels];
    const lines = options.map(option => `act(${at}, e -> new Select(e).${method}(${dq(option)}));`);
    return target.type === 'select-multiple' ? [`act(${at}, e -> new Select(e).deselectAll());`, ...lines] : lines;
  },
  upload: ({ files }, at) => `wait.until(d -> d.findElement(${at})).sendKeys(${files.map(file => `testFile(${dq(file)})`).join(' + "\\n" + ')});`,
  press: ({ key }, at) => `act(${at}, e -> e.sendKeys(${keys(key)}));`,
  drag: (_, at, to) => `act(${at}, e -> new Actions(driver).moveToElement(e).dragAndDrop(e, driver.findElement(${to})).perform());`
};

const syntax = {
  comment: '//',
  reference: (className, field) => `${className}.${field}`,
  locator: (kind, value, hosts) => (hosts.length ? `inShadow(${[value, ...hosts].join(', ')})` : `By.${kind === 'css' ? 'cssSelector' : 'xpath'}(${value})`),
  switchTab: (page) => `driver.switchTo().window(tabs.get(${page}));`,
  rememberTab: ['wait.until(d -> d.getWindowHandles().size() > tabs.size());',
    'driver.getWindowHandles().stream().filter(handle -> !tabs.contains(handle)).findFirst().ifPresent(tabs::add);'],
  enterFrame: (at) => `wait.until(ExpectedConditions.frameToBeAvailableAndSwitchToIt(${at}));`,
  leaveFrame: 'driver.switchTo().defaultContent();',
  dialog: ({ kind, accepted, text: answer }) => {
    const present = 'wait.until(ExpectedConditions.alertIsPresent())';
    return [...(kind === 'prompt' && accepted ? [`${present}.sendKeys(${dq(answer)});`] : []), `${present}.${accepted ? 'accept' : 'dismiss'}();`];
  },
  action: (step, at, to) => ACTIONS[step.kind](step, at, to),
  page: (step) => ({
    goto: () => [
      ...(step.isNewTab ? ['driver.switchTo().newWindow(WindowType.TAB);', 'tabs.add(driver.getWindowHandle());'] : []),
      `driver.get(${dq(step.url)});`
    ],
    expectUrl: () => `wait.until(ExpectedConditions.urlMatches(${dq(step.pattern)}));`,
    expectText: () => `wait.until(d -> d.findElement(By.tagName("body")).getText().contains(${dq(step.value)}));`,
    scroll: () => '((JavascriptExecutor) driver).executeScript("window.scrollTo(0, document.documentElement.scrollHeight)");',
    press: () => `driver.switchTo().activeElement().sendKeys(${keys(step.key)});`
  }[step.kind]()),
  screenshot: (file) => `screenshot(${dq(file)});`
};

const HELPERS = {
  act: `
    /** Retry until the element is ready, so a slow page does not fail the test. */
    private void act(By locator, Consumer<WebElement> action) {
        wait.until(d -> {
            WebElement element = d.findElement(locator);
            // A styled checkbox is often transparent: usable, but not "displayed".
            boolean canBeSeen = element.isDisplayed() || List.of("checkbox", "radio").contains(String.valueOf(element.getAttribute("type")));
            if (!canBeSeen || !element.isEnabled()) return false;
            action.accept(element);
            return true;
        });
    }`,
  fill: `
    private void fill(By locator, String text) {
        act(locator, e -> { e.clear(); e.sendKeys(text); });
    }`,
  setValue: `
    /** Dates, sliders and colours: typing them depends on the computer's language. */
    private void setValue(By locator, String value) {
        act(locator, e -> ((JavascriptExecutor) driver).executeScript(
            "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(arguments[0], arguments[1]);"
            + "['input', 'change'].forEach(type => arguments[0].dispatchEvent(new Event(type, {bubbles: true})));", e, value));
    }`,
  secret: `
    private static String secret(String name) {
        String value = System.getenv(name);
        if (value == null) throw new IllegalStateException("Set the " + name + " environment variable");
        return value;
    }`,
  testFile: `
    private static String testFile(String name) {
        return Path.of("test-files", name).toAbsolutePath().toString();
    }`,
  screenshot: `
    private void screenshot(String file) {
        try {
            Files.write(Path.of(file), ((TakesScreenshot) driver).getScreenshotAs(OutputType.BYTES));
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }`
};

const IN_SHADOW = `
    private static By inShadow(String css, String... hosts) {
        return new By() {
            @Override
            public List<WebElement> findElements(SearchContext context) {
                SearchContext root = context;
                for (String host : hosts) root = root.findElement(By.cssSelector(host)).getShadowRoot();
                return root.findElements(By.cssSelector(css));
            }
        };
    }`;
const SHADOW_IMPORTS = ['import java.util.List;', 'import org.openqa.selenium.SearchContext;', 'import org.openqa.selenium.WebElement;'];

const SETUP = `    private WebDriver driver;
    private WebDriverWait wait;

    @BeforeEach
    void openBrowser() {
        ChromeOptions options = new ChromeOptions();
        options.addArguments("--window-size=1280,900");
        if (System.getenv("HEADLESS") != null) options.addArguments("--headless=new");
        driver = new ChromeDriver(options);
        wait = new WebDriverWait(driver, Duration.ofSeconds(10));
        wait.ignoreAll(List.of(NoSuchElementException.class, StaleElementReferenceException.class,
            InvalidElementStateException.class, NoSuchShadowRootException.class));
    }

    @AfterEach
    void closeBrowser() {
        if (driver != null) driver.quit();
    }`;

export function emitSeleniumJava({ steps, secrets }, { pageObjects = false, screenshots = false, assertions = [], title }) {
  const { body, pages, warnings, usesTabs } = walkSteps(steps, syntax, { pageObjects, screenshots });
  const checks = renderAssertions(assertions, 'selenium-java');
  const all = [...body, ...checks].join('\n');
  const helpers = Object.keys(HELPERS).filter(name => new RegExp(`(?<![.\\w])${name}\\(`).test(name === 'act' ? `${all} act(` : all));

  const code = [
    'import java.nio.file.Files;', 'import java.nio.file.Path;', 'import java.time.Duration;', 'import java.util.ArrayList;', 'import java.util.List;',
    'import java.util.function.Consumer;', '',
    'import org.junit.jupiter.api.AfterEach;', 'import org.junit.jupiter.api.BeforeEach;', 'import org.junit.jupiter.api.Test;',
    'import org.openqa.selenium.*;', 'import org.openqa.selenium.chrome.ChromeDriver;', 'import org.openqa.selenium.chrome.ChromeOptions;',
    'import org.openqa.selenium.interactions.Actions;',
    'import org.openqa.selenium.support.ui.ExpectedConditions;', 'import org.openqa.selenium.support.ui.Select;', 'import org.openqa.selenium.support.ui.WebDriverWait;',
    ...pages.map(({ className }) => `import pages.${className};`), '',
    ...(secrets.length ? [`// Set before running: ${secrets.join(', ')}`] : []),
    `class ${pascal(title) || 'Recorded'}Test {`, SETUP,
    ...helpers.map(name => HELPERS[name]),
    ...(all.includes('inShadow(') ? [IN_SHADOW] : []),
    '', '    @Test', '    void recordedFlow() {',
    ...(usesTabs ? ['        List<String> tabs = new ArrayList<>(List.of(driver.getWindowHandle()));', ''] : []),
    ...body, ...(checks.length ? ['', ...checks] : []), '    }', '}', ''
  ].join('\n');

  return {
    path: `src/test/java/${pascal(title) || 'Recorded'}Test.java`, code, warnings, body: [...body, ...checks],
    pages: pages.map(({ className, fields }) => {
      const usesShadow = fields.some(([, locator]) => locator.startsWith('inShadow('));
      return {
        path: `src/test/java/pages/${className}.java`,
        code: ['package pages;', '', ...(usesShadow ? SHADOW_IMPORTS : []), 'import org.openqa.selenium.By;', '',
          `public final class ${className} {`,
          ...fields.map(([name, locator]) => `    public static final By ${name} = ${locator};`),
          ...(usesShadow ? [IN_SHADOW] : []), '', `    private ${className}() {}`, '}', ''].join('\n')
      };
    })
  };
}
