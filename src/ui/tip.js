/** 全站共用一个浮动提示层 */
let node = null;
let current = null;

function ensure() {
  if (!node) {
    node = document.createElement('div');
    node.className = 'tip';
    node.setAttribute('role', 'tooltip');
    document.body.appendChild(node);
  }
  return node;
}

export function showTip(html, x, y) {
  const el = ensure();
  el.innerHTML = html;
  el.classList.add('show');
  const rect = el.getBoundingClientRect();
  const left = Math.min(window.innerWidth - rect.width - 12, Math.max(12, x - rect.width / 2));
  const top = y - rect.height - 14 < 8 ? y + 18 : y - rect.height - 14;
  el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

export function hideTip() {
  if (node) node.classList.remove('show');
  current = null;
}

/** 给元素挂上提示：htmlFn 返回字符串 */
export function tipOn(el, htmlFn) {
  el.addEventListener('mouseenter', (e) => {
    current = el;
    showTip(htmlFn(), e.clientX, e.clientY);
  });
  el.addEventListener('mousemove', (e) => {
    if (current === el) showTip(htmlFn(), e.clientX, e.clientY);
  });
  el.addEventListener('mouseleave', () => {
    if (current === el) hideTip();
  });
}
