interface Site {
  name: string;
  url: string;
  description: string;
}

function getElement<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }

  return element;
}

const elements = {
  availability: getElement("#availability"),
  counter: getElement("#counter"),
  emptyMessage: getElement("#empty-message"),
  emptyState: getElement("#empty-state"),
  next: getElement<HTMLButtonElement>("#next"),
  previous: getElement<HTMLButtonElement>("#previous"),
  progress: getElement(".progress-track"),
  progressFill: getElement("#progress-fill"),
  random: getElement<HTMLButtonElement>("#random"),
  slide: getElement("#slide"),
  slideNumber: getElement("#slide-number"),
  siteDescription: getElement("#site-description"),
  siteName: getElement("#site-name"),
  status: getElement("#status"),
  visitLink: getElement<HTMLAnchorElement>("#visit-link"),
  sideFrame: getElement<HTMLIFrameElement>("#slide-frame"),
};

let availableSites: Site[] = [];
let activeIndex = 0;

function secureCheckUrl(address: string): URL {
  const url = new URL(address);

  if (window.location.protocol === "https:" && url.protocol === "http:") {
    url.protocol = "https:";
  }

  return url;
}

async function isReachable(site: Site): Promise<boolean> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    await fetch(secureCheckUrl(site.url), {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      signal: controller.signal,
    });

    return true;
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      return false;
    }

    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function renderSlide(): void {
  const site = availableSites[activeIndex];

  if (!site) {
    return;
  }

  elements.slideNumber.textContent = `NO. ${String(activeIndex + 1).padStart(2, "0")}`;
  elements.siteName.textContent = site.name;
  elements.siteDescription.textContent = site.description;
  elements.visitLink.href = site.url;

  const nextFrame = elements.sideFrame.cloneNode(false) as HTMLIFrameElement;

  nextFrame.removeAttribute("src");
  nextFrame.title = `${site.name} website preview`;

  elements.sideFrame.replaceWith(nextFrame);
  elements.sideFrame = nextFrame;
  elements.sideFrame.src = site.url;
  elements.counter.textContent = `${String(activeIndex + 1).padStart(2, "0")} / ${String(availableSites.length).padStart(2, "0")} available`;
  elements.progressFill.style.width = `${((activeIndex + 1) / availableSites.length) * 100}%`;
  elements.previous.disabled = availableSites.length < 2;
  elements.next.disabled = availableSites.length < 2;
  elements.random.disabled = availableSites.length < 2;
}

function showSlide(index: number): void {
  activeIndex = (index + availableSites.length) % availableSites.length;

  renderSlide();
}

async function loadSites(): Promise<void> {
  elements.status.classList.remove("error");
  elements.status.textContent = "Loading the website list…";
  elements.slide.hidden = true;
  elements.emptyState.hidden = true;
  elements.progress.setAttribute("aria-valuenow", "0");
  elements.progressFill.style.width = "0";
  elements.availability.textContent = "Verifying links";
  elements.counter.textContent = "Checking the list";
  elements.next.disabled = true;
  elements.previous.disabled = true;
  elements.random.disabled = true;

  try {
    const response = await fetch(new URL("sites.json", window.location.href), {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(
        `Could not load the generated website list (HTTP ${response.status}).`,
      );
    }

    const sites: Site[] = await response.json();

    if (
      !Array.isArray(sites) ||
      sites.some((site) => !site.name || !site.url || !site.description)
    ) {
      throw new Error("The generated website list is invalid.");
    }

    if (sites.length === 0) {
      throw new Error("The generated website list is empty.");
    }

    let completed = 0;
    let nextSite = 0;

    const results = new Array<boolean>(sites.length).fill(false);
    const concurrency = Math.min(10, sites.length);

    elements.status.textContent = `Checking ${sites.length} websites…`;

    async function checkNext(): Promise<void> {
      while (nextSite < sites.length) {
        const siteIndex = nextSite++;

        results[siteIndex] = await isReachable(sites[siteIndex]!);

        completed += 1;

        const percent = Math.round((completed / sites.length) * 100);

        elements.progress.setAttribute("aria-valuenow", String(percent));
        elements.progressFill.style.width = `${percent}%`;
        elements.status.textContent = `Checking websites… ${completed} of ${sites.length}`;
      }
    }

    await Promise.all(Array.from({ length: concurrency }, checkNext));

    availableSites = sites.filter((_, index) => results[index]);
    activeIndex = 0;

    elements.availability.textContent = `${availableSites.length} responding`;

    if (availableSites.length === 0) {
      elements.counter.textContent = "No available websites";

      // prettier-ignore
      elements.emptyMessage.textContent = "None of the listed websites responded to a browser connection check. Try again in a little while.";
      elements.emptyState.hidden = false;
      elements.status.textContent = `Checked ${sites.length} websites.`;

      return;
    }

    elements.slide.hidden = false;

    renderSlide();

    elements.status.textContent = `${availableSites.length} of ${sites.length} websites responded. Use the arrows or ← → keys to browse.`;
  } catch (error) {
    elements.availability.textContent = "Unable to load";
    elements.counter.textContent = "List unavailable";
    elements.emptyMessage.textContent =
      error instanceof Error ? error.message : String(error);
    elements.emptyState.hidden = false;
    elements.status.classList.add("error");
    elements.status.textContent = "Could not load the website list.";
  }
}

elements.previous.addEventListener("click", () => showSlide(activeIndex - 1));

elements.next.addEventListener("click", () => showSlide(activeIndex + 1));
elements.random.addEventListener("click", () => {
  if (availableSites.length < 2) {
    return;
  }

  // prettier-ignore
  const offset = 1 + Math.floor(Math.random() * (availableSites.length - 1));

  showSlide(activeIndex + offset);
});

document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }

  if (event.key === "ArrowLeft" && availableSites.length > 1) {
    showSlide(activeIndex - 1);
  } else if (event.key === "ArrowRight" && availableSites.length > 1) {
    showSlide(activeIndex + 1);
  }
});

await loadSites();
