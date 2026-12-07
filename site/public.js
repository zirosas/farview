// A testing URL is optional: the contact link works before invitations are ready.
fetch(new URL('./site.json', document.currentScript.src))
  .then(response => response.ok ? response.json() : null)
  .then(config => {
    if (!config?.testingUrl) return;
    const url = new URL(config.testingUrl);
    if (url.protocol !== 'https:' || url.hostname !== 'play.google.com') return;
    for (const link of document.querySelectorAll('[data-testing-link]')) {
      link.href = url.href;
      link.textContent = 'Join the Google Play test';
    }
  })
  .catch(() => {});
