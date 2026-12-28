document.addEventListener('DOMContentLoaded', function () {
  var btn = document.getElementById('offline-reload-btn');
  if (btn) {
    btn.addEventListener('click', function () {
      window.location.reload();
    });
  }
});
