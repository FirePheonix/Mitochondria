window.mito.invoke('state').then(
  (s) => { document.getElementById('out').textContent = JSON.stringify(s, null, 2); },
  (e) => { document.getElementById('out').textContent = 'error: ' + e; },
);
