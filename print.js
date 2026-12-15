chrome.storage.session.get('print').then(async ({ print: job }) => {
  if (!job) return;
  document.title = job.title; // Chrome offers the title as the PDF file name
  // job.html is built by extract.js from an allowlist of tags and URL schemes; this page's CSP blocks scripts anyway.
  document.body.innerHTML = job.html;
  await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
  print();
});
