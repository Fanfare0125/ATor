/* ATor search page */

document.getElementById('q').addEventListener('keydown', function(e) {
  if (e.key === 'Enter') doSearch();
});

function doSearch() {
  var q = document.getElementById('q').value.trim();
  if (!q) return;
  document.getElementById('search-status').style.display = '';
}
