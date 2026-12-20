/* Bootstrap nav from data-page attribute on own script tag */
(function() {
  var scripts = document.getElementsByTagName('script');
  var me = scripts[scripts.length - 1];
  var page = me.getAttribute('data-page');
  if (page) injectNav(page);
})();
