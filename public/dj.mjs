// A single glide on entry. No idle loop, pose cycling or render polling.
const seen = new WeakSet();

export function refreshSprites(scope = document, animate = true) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const node of scope.querySelectorAll(".robot-sprite")) {
    if (seen.has(node) || node.closest("dialog:not([open])")) continue;
    seen.add(node);
    if (!animate || reduced || node.closest(".without-entrance")) continue;

    const vote = node.closest(".robot-pop");
    node.animate([
      { transform: vote ? "translateY(102%)" : "translateY(15%)", opacity: 0 },
      { transform: "translateY(0)", opacity: 1 }
    ], {
      delay: vote ? 480 : 110,
      duration: vote ? 580 : 470,
      easing: "cubic-bezier(.2,.72,.18,1)",
      fill: "backwards"
    });
  }
}
