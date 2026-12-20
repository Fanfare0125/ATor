/* marker shapes: a setting remembered in this browser. every .shapes-toggle button shows and switches it,
   and a 'markershapes' event on document tells the charts to redraw. */

var MARKER_SHAPES_KEY = 'ator-marker-shapes';
var markerShapes = false;
try { markerShapes = localStorage.getItem(MARKER_SHAPES_KEY) === 'on'; } catch (e) { /* storage blocked: lasts for this visit only */ }

function markerShapesOn() { return markerShapes; }

function showMarkerShapes() {
  document.querySelectorAll('.shapes-toggle').forEach(function(button) {
    button.setAttribute('aria-pressed', markerShapes);
    button.querySelector('b').textContent = markerShapes ? 'On' : 'Off';
  });
}

function setMarkerShapes(on) {
  if (on === markerShapes) return;
  markerShapes = on;
  showMarkerShapes();
  document.dispatchEvent(new Event('markershapes'));
}

document.querySelectorAll('.shapes-toggle').forEach(function(button) {
  button.addEventListener('click', function() {
    setMarkerShapes(!markerShapes);
    try { localStorage.setItem(MARKER_SHAPES_KEY, markerShapes ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
  });
});
/* another tab changed it */
window.addEventListener('storage', function(e) { if (e.key === MARKER_SHAPES_KEY) setMarkerShapes(e.newValue === 'on'); });

showMarkerShapes();
