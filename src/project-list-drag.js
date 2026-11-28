(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaProjectListDrag = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  function bind(host, actions, { page = document, surface = window } = {}) {
    const scroll = host.closest('.task-scroll');
    const capture = { capture: true };
    let gesture = null;

    const afterMiddle = (element, y) => {
      const rect = element.getBoundingClientRect();
      return y > rect.top + rect.height / 2;
    };

    function hitTest(x, y) {
      const { id, type, projectId } = gesture;
      const point = page.elementFromPoint(x, y);
      const group = point?.closest('.project-group[data-project-id]');
      if (type === 'project') {
        if (!group || group.dataset.projectId === id) return null;
        const after = afterMiddle(group.querySelector('.project-header'), y);
        return { element: group, className: after ? 'project-drop-after' : 'project-drop-before',
          apply: () => actions.reorderProject(id, group.dataset.projectId, after) };
      }

      const day = point?.closest('.calendar-day[data-date]');
      if (day) return { element: day, className: 'drag-over',
        apply: () => actions.moveTaskToDate(id, day.dataset.date) };
      if (!group) return null;
      const row = point.closest('.task-list > .task-item[data-task-id]:not(.completed)');
      if (row?.dataset.taskId === id) return null;
      if (row) {
        const after = afterMiddle(row, y);
        return { element: row, className: after ? 'drop-after' : 'drop-before',
          apply: () => actions.reorderTask(id, row.dataset.taskId, after, group.dataset.projectId) };
      }
      if (group.dataset.projectId === projectId) return null;
      return { element: group, className: 'task-drop-target',
        apply: () => actions.moveTaskToProject(id, group.dataset.projectId) };
    }

    function preview(target) {
      gesture.target?.element.classList.remove(gesture.target.className);
      target?.element.classList.add(target.className);
      gesture.target = target;
    }

    function scrollNearEdge() {
      if (!gesture?.moved || !scroll) return;
      const { x, y } = gesture;
      const bounds = scroll.getBoundingClientRect();
      if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
        const before = scroll.scrollTop;
        if (y < bounds.top + 30) scroll.scrollTop -= 7;
        if (y > bounds.bottom - 30) scroll.scrollTop += 7;
        if (before !== scroll.scrollTop) preview(hitTest(x, y));
      }
      gesture.frame = surface.requestAnimationFrame(scrollNearEdge);
    }

    function finish(event, cancelled = false) {
      if (!gesture || (event?.pointerId != null && event.pointerId !== gesture.pointerId)) return;
      const current = gesture;
      const target = !cancelled && current.moved && current.source.isConnected
        ? hitTest(event.clientX, event.clientY) : null;
      // Execute the existing reorder routine only once, with the release
      // position. Capture keeps cancellations and out-of-window releases safe.
      preview(null);
      gesture = null;
      if (current.frame != null) surface.cancelAnimationFrame(current.frame);
      current.source.classList.remove(current.type === 'task' ? 'dragging' : 'project-dragging');
      if (host.hasPointerCapture(current.pointerId)) host.releasePointerCapture(current.pointerId);
      if (current.moved && event?.cancelable) event.preventDefault();
      if (target) Promise.resolve().then(target.apply).catch((error) => console.error('无法保存拖动结果', error));
    }

    host.addEventListener('pointerdown', (event) => {
      if (gesture || event.button !== 0) return;
      const handle = event.target.closest('[data-list-drag]');
      const type = handle?.dataset.listDrag;
      if (type !== 'task' && type !== 'project') return;
      const group = handle.closest('.project-group[data-project-id]');
      const source = type === 'task' ? handle.closest('.task-list > .task-item[data-task-id]:not(.completed)') : group;
      if (!group || !source || !host.contains(source)) return;
      const id = type === 'task' ? source.dataset.taskId : group.dataset.projectId;
      gesture = { type, id, projectId: group.dataset.projectId, source,
        pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
        x: event.clientX, y: event.clientY, moved: false, frame: null, target: null };
      host.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    surface.addEventListener('pointermove', (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      if (!gesture.moved) {
        if (Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.startY) < 5) return;
        gesture.moved = true;
        gesture.source.classList.add(gesture.type === 'task' ? 'dragging' : 'project-dragging');
        gesture.frame = surface.requestAnimationFrame(scrollNearEdge);
      }
      preview(hitTest(gesture.x, gesture.y));
      if (event.cancelable) event.preventDefault();
    }, capture);
    surface.addEventListener('pointerup', (event) => finish(event), capture);
    surface.addEventListener('pointercancel', (event) => finish(event, true), capture);
    host.addEventListener('lostpointercapture', (event) => finish(event, true));
    surface.addEventListener('blur', () => finish(null, true));
    surface.addEventListener('keydown', (event) => {
      if (!gesture || event.key !== 'Escape') return;
      finish(null, true);
      event.preventDefault();
      event.stopPropagation();
    }, capture);
  }

  return { bind };
});
