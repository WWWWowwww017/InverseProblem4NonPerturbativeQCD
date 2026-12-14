(function () {
  document.documentElement.classList.add("js");
  const body = document.body;
  const languageButton = document.querySelector(".language-button");
  const languageKey = "qcd-inverse-language";

  function setLanguage(language) {
    body.dataset.language = language;
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
    document.title = language === "en" ? body.dataset.titleEn : body.dataset.titleZh;
    document.querySelectorAll("[data-label-zh][data-label-en]").forEach(function (node) {
      node.setAttribute("aria-label", language === "en" ? node.dataset.labelEn : node.dataset.labelZh);
    });
    document.querySelectorAll("[data-title-zh][data-title-en]").forEach(function (node) {
      node.setAttribute("title", language === "en" ? node.dataset.titleEn : node.dataset.titleZh);
    });
    if (languageButton) {
      languageButton.setAttribute("aria-pressed", language === "en" ? "true" : "false");
    }
    try {
      window.localStorage.setItem(languageKey, language);
    } catch (error) {
      // Storage is optional on static pages.
    }
  }

  if (languageButton) {
    languageButton.addEventListener("click", function () {
      setLanguage(body.dataset.language === "en" ? "zh" : "en");
    });
  }

  try {
    const storedLanguage = window.localStorage.getItem(languageKey);
    if (storedLanguage === "en" || storedLanguage === "zh") {
      setLanguage(storedLanguage);
    }
  } catch (error) {
    // Use Chinese as the default when storage is unavailable.
  }

  document.querySelectorAll('a[href="#top"]').forEach(function (link) {
    link.addEventListener("click", function (event) {
      event.preventDefault();
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    });
  });

  const archiveEntries = Array.from(document.querySelectorAll(".archive-entry"));
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const archiveDuration = 380;

  function clearArchiveAnimationStyles(content) {
    content.style.removeProperty("height");
    content.style.removeProperty("opacity");
    content.style.removeProperty("transform");
    content.style.removeProperty("padding-bottom");
  }

  function cancelArchiveAnimation(entry, content) {
    if (entry._archiveTimer) {
      window.clearTimeout(entry._archiveTimer);
      entry._archiveTimer = null;
    }
    if (entry._archiveFrame) {
      window.cancelAnimationFrame(entry._archiveFrame);
      entry._archiveFrame = null;
    }
    if (entry._archiveOnTransitionEnd) {
      content.removeEventListener("transitionend", entry._archiveOnTransitionEnd);
      entry._archiveOnTransitionEnd = null;
    }
    if (typeof content.getAnimations === "function") {
      content.getAnimations().forEach(function (animation) { animation.cancel(); });
    }
  }

  function parseTranslateY(transform) {
    if (!transform || transform === "none") return 0;
    const match = transform.match(/^matrix(?:3d)?\((.+)\)$/);
    if (!match) return 0;
    const values = match[1].split(",").map(Number);
    return transform.startsWith("matrix3d") ? (values[13] || 0) : (values[5] || 0);
  }

  function readArchiveVisualState(content) {
    const computed = window.getComputedStyle(content);
    const rect = content.getBoundingClientRect();
    return {
      height: rect.height,
      opacity: Number.parseFloat(computed.opacity) || 0,
      transform: parseTranslateY(computed.transform),
      paddingBottom: Number.parseFloat(computed.paddingBottom) || 0,
    };
  }

  function setArchiveExpanded(entry, expanded) {
    const summary = entry.querySelector(".archive-summary");
    if (summary) {
      summary.setAttribute("aria-expanded", expanded ? "true" : "false");
    }
  }

  function animateArchive(entry, expanded) {
    const content = entry.querySelector(".archive-content");
    if (!content) {
      entry.open = expanded;
      setArchiveExpanded(entry, expanded);
      return;
    }

    const current = readArchiveVisualState(content);
    const wasOpen = entry.open;
    cancelArchiveAnimation(entry, content);
    entry._archiveTarget = expanded;
    setArchiveExpanded(entry, expanded);

    if (reducedMotionQuery.matches) {
      entry.open = expanded;
      entry.removeAttribute("data-animating");
      clearArchiveAnimationStyles(content);
      return;
    }

    entry.setAttribute("data-animating", "");
    entry.open = true;
    const startHeight = wasOpen ? current.height : 0;
    const startOpacity = wasOpen ? current.opacity : 0;
    const startTransform = wasOpen ? current.transform : 8;
    const startPaddingBottom = wasOpen ? current.paddingBottom : 0;
    content.style.transition = "none";
    content.style.height = "auto";
    content.style.removeProperty("padding-bottom");
    const naturalHeight = content.getBoundingClientRect().height;
    const naturalPaddingBottom = window.getComputedStyle(content).paddingBottom;
    content.style.height = startHeight + "px";
    content.style.paddingBottom = startPaddingBottom + "px";
    content.style.opacity = String(startOpacity);
    content.style.transform = "translateY(" + startTransform + "px)";

    // Force the current pixel state to be painted before the next frame targets the new state.
    content.getBoundingClientRect();
    content.style.removeProperty("transition");
    entry._archiveNaturalHeight = naturalHeight;
    entry._archiveNaturalPaddingBottom = naturalPaddingBottom;

    function finish() {
      if (entry._archiveTarget !== expanded) return;
      if (entry._archiveTimer) {
        window.clearTimeout(entry._archiveTimer);
        entry._archiveTimer = null;
      }
      if (entry._archiveFrame) {
        window.cancelAnimationFrame(entry._archiveFrame);
        entry._archiveFrame = null;
      }
      if (entry._archiveOnTransitionEnd) {
        content.removeEventListener("transitionend", entry._archiveOnTransitionEnd);
        entry._archiveOnTransitionEnd = null;
      }

      content.style.height = expanded ? "auto" : "0px";
      content.style.paddingBottom = expanded ? "" : "0px";
      content.style.opacity = expanded ? "1" : "0";
      content.style.transform = expanded ? "translateY(0)" : "translateY(8px)";

      if (!expanded) {
        // The content is already at its closed visual state before details is hidden.
        entry.open = false;
        entry.removeAttribute("data-animating");
        clearArchiveAnimationStyles(content);
        return;
      }

      // Switch the completed open state to natural height without creating a second transition.
      content.style.transition = "none";
      content.getBoundingClientRect();
      content.style.removeProperty("height");
      content.style.removeProperty("opacity");
      content.style.removeProperty("transform");
      content.getBoundingClientRect();
      content.style.removeProperty("transition");
      entry.removeAttribute("data-animating");
    }

    function onTransitionEnd(event) {
      if (event.target === content && event.propertyName === "height") finish();
    }

    entry._archiveOnTransitionEnd = onTransitionEnd;
    content.addEventListener("transitionend", onTransitionEnd);
    entry._archiveFrame = window.requestAnimationFrame(function () {
      entry._archiveFrame = null;
      if (entry._archiveTarget !== expanded) return;
      if (expanded) {
        content.style.removeProperty("padding-bottom");
      }
      const targetHeight = expanded ? entry._archiveNaturalHeight : 0;
      content.style.paddingBottom = expanded ? entry._archiveNaturalPaddingBottom : "0px";
      content.style.height = targetHeight + "px";
      content.style.opacity = expanded ? "1" : "0";
      content.style.transform = expanded ? "translateY(0)" : "translateY(8px)";
    });
    entry._archiveTimer = window.setTimeout(finish, archiveDuration + 160);
  }

  archiveEntries.forEach(function (entry) {
    const summary = entry.querySelector(".archive-summary");
    setArchiveExpanded(entry, entry.open);
    if (!summary) return;
    summary.addEventListener("click", function (event) {
      event.preventDefault();
      const target = entry._archiveTarget === undefined ? entry.open : entry._archiveTarget;
      animateArchive(entry, !target);
    });
  });

  function revealArchiveTarget(hash) {
    const target = document.getElementById(hash.slice(1));
    const entry = target && target.closest(".archive-entry");
    if (!entry) return;
    const content = entry.querySelector(".archive-content");
    cancelArchiveAnimation(entry, content);
    clearArchiveAnimationStyles(content);
    entry.removeAttribute("data-animating");
    entry._archiveTarget = true;
    entry.open = true;
    setArchiveExpanded(entry, true);
    entry.classList.add("is-visible");
    window.requestAnimationFrame(function () {
      target.scrollIntoView({ block: "start" });
    });
  }

  document.querySelectorAll('a[href^="#"]').forEach(function (link) {
    link.addEventListener("click", function () {
      revealArchiveTarget(link.hash);
    });
  });
  window.addEventListener("hashchange", function () {
    revealArchiveTarget(window.location.hash);
  });
  revealArchiveTarget(window.location.hash);

  const revealItems = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const observer = new IntersectionObserver(function (entries, currentObserver) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) {
          return;
        }
        entry.target.classList.add("is-visible");
        currentObserver.unobserve(entry.target);
      });
    }, { threshold: 0.04, rootMargin: "0px 0px -20px 0px" });

    revealItems.forEach(function (item) {
      observer.observe(item);
    });
  } else {
    revealItems.forEach(function (item) {
      item.classList.add("is-visible");
    });
  }

  // Accessible tabs for Application deep-dive sections
  document.querySelectorAll("[data-tabs]").forEach(function (shell) {
    const tabs = Array.from(shell.querySelectorAll('[role="tab"]'));
    const panels = Array.from(shell.querySelectorAll('[role="tabpanel"]'));

    function activateTab(tab, focusTab) {
      const targetId = tab.getAttribute("aria-controls");
      tabs.forEach(function (btn) {
        const selected = btn === tab;
        btn.classList.toggle("is-active", selected);
        btn.setAttribute("aria-selected", selected ? "true" : "false");
        btn.tabIndex = selected ? 0 : -1;
      });
      panels.forEach(function (panel) {
        const active = panel.id === targetId;
        panel.classList.toggle("is-active", active);
        panel.hidden = !active;
      });
      if (focusTab) tab.focus();
    }

    tabs.forEach(function (tab, index) {
      tab.tabIndex = tab.classList.contains("is-active") ? 0 : -1;
      tab.addEventListener("click", function () {
        activateTab(tab, false);
      });
      tab.addEventListener("keydown", function (event) {
        let nextIndex = null;
        if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = tabs.length - 1;
        if (nextIndex !== null) {
          event.preventDefault();
          activateTab(tabs[nextIndex], true);
        }
      });
    });
  });

  // Lightweight figure zoom lightbox
  const lightbox = document.getElementById("figure-lightbox");
  const lightboxImg = document.getElementById("lightbox-image");
  const lightboxCaption = document.getElementById("lightbox-caption");
  let lastLightboxTrigger = null;

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.removeProperty("overflow");
    if (lastLightboxTrigger && typeof lastLightboxTrigger.focus === "function") {
      lastLightboxTrigger.focus();
    }
    lastLightboxTrigger = null;
  }

  function openLightbox(trigger) {
    if (!lightbox || !lightboxImg) return;
    const src = trigger.getAttribute("data-lightbox-src");
    const innerImg = trigger.querySelector("img");
    const figure = trigger.closest("figure");
    const figcaption = figure ? figure.querySelector("figcaption") : null;
    if (!src) return;

    lastLightboxTrigger = trigger;
    lightboxImg.src = src;
    lightboxImg.alt = innerImg ? innerImg.alt : "";
    if (lightboxCaption) {
      lightboxCaption.innerHTML = figcaption ? figcaption.innerHTML : "";
    }
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    const closeBtn = lightbox.querySelector(".lightbox-close");
    if (closeBtn) closeBtn.focus();
  }

  if (lightbox) {
    document.querySelectorAll("[data-lightbox-src]").forEach(function (trigger) {
      trigger.addEventListener("click", function () {
        openLightbox(trigger);
      });
    });
    lightbox.querySelectorAll("[data-lightbox-close]").forEach(function (node) {
      node.addEventListener("click", closeLightbox);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !lightbox.hidden) {
        closeLightbox();
      }
    });
  }
})();
