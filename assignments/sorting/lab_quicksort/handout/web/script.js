// Quick Sort Visualiser
// Author: <your name here>
//
// Part B of the lab. You are writing quick sort again, in JavaScript, and
// showing what it does on screen: a recursion tree in #stage, a partition
// workspace, and a call stack.
//
// The C++ in Part A runs to completion and prints an answer. That will not
// work here: if you sort the array in a normal loop, the browser paints once
// at the end and the user sees nothing move. So your sort has to pause
// between steps. The sleep()/pause() helpers below are how you do that --
// they, the buttons, and the drawing primitives that follow are all
// provided. Read them, then work through the three TODOs in order.

// ---------------------------------------------------------------------------
// Helpers -- provided. You should not need to change these.
// ---------------------------------------------------------------------------

function sleep(ms){
  return new Promise(function(resolve){ setTimeout(resolve, ms); });
}

function readNumbers(){
  var text = document.getElementById("numbers").value;
  return text.split(/[,\s]+/)
             .filter(function(s){ return s.length > 0; })
             .map(Number)
             .filter(function(n){ return !isNaN(n); });
}

function setStatus(m){ document.getElementById("status").textContent = m; }

function setCounts(){
  document.getElementById("comparisons").textContent = comparisons;
  document.getElementById("swaps").textContent = swaps;
  document.getElementById("maxDepth").textContent = maxDepthSeen;
}

// Pop the current comparison up over the tree.
function showPopup(a, pivot, takeLeft){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  var main = document.createTextNode(a + "  ≤  " + pivot + " ?");
  el.appendChild(main);
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = takeLeft ? "yes → ≤ pivot" : "no → > pivot";
  el.appendChild(v);
  el.className = "popup show";
}

function hidePopup(){
  document.getElementById("popup").className = "popup";
}

// Node transitions are set in CSS at a fixed duration; at high speed they
// would trail the algorithm, so scale them with the slider too.
function applyMotionSpeed(){
  var t = Math.max(60, 330 / speedFactor) / 1000;
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--moveTime", t + "s");
  }
}

// ---------------------------------------------------------------------------
// The workspace: the Lomuto partition lane over v[lo..hi], and the pivot --
// provided. Your partition() calls these; you should not need to change them.
// ---------------------------------------------------------------------------

// Draw the closed slice [lo, hi] as one lane with three regions: <= pivot
// (settled, left of i), > pivot (settled, right of i but left of j), and
// unexamined (right of j -- the scan has not reached it yet). Pass j as null
// once the scan itself has finished, which folds everything past i straight
// into the "> pivot" region with no "unseen" cells left over. pivotIdx is
// wherever the pivot actually sits in v right now.
function drawPartitionLane(v, lo, hi, i, j, pivotIdx){
  var lane = document.getElementById("laneSlice");
  lane.innerHTML = "";
  for (var idx = lo; idx <= hi; idx++){
    var k = "wcell";
    if (idx === pivotIdx)            k += " pivot";
    else if (idx === j)              k += " head";
    else if (idx <= i)                k += " le";
    else if (j === null || idx < j)  k += " gt";
    else                              k += " unseen";
    var c = document.createElement("div");
    c.className = k;
    c.textContent = v[idx];
    lane.appendChild(c);
  }
}

function setPointers(i, j){
  document.getElementById("ptrI").textContent = "i = " + i;
  document.getElementById("ptrJ").textContent = (j === null ? "j = --" : "j = " + j);
}

function setPivotReadout(value){
  document.getElementById("ptrPivot").textContent = value;
}

function clearWorkspace(){
  document.getElementById("laneSlice").innerHTML = "";
  document.getElementById("ptrI").textContent = "i = --";
  document.getElementById("ptrJ").textContent = "j = --";
  document.getElementById("ptrPivot").textContent = "--";
}

// Fly a copy of each cell's value to the other cell's current screen
// position, then let the caller redraw the lane in its settled order. Two
// movers travel at once, because a swap is two values trading places, not
// one value travelling into an empty slot.
function swapCells(laneId, a, b){
  var lane = document.getElementById(laneId);
  var work = document.querySelector(".work");
  var elA = lane.children[a], elB = lane.children[b];
  if (!elA || !elB || !work) return;
  var wb = work.getBoundingClientRect();
  var ra = elA.getBoundingClientRect();
  var rb = elB.getBoundingClientRect();
  var travel = Math.max(40, 280 / speedFactor);

  function fly(from, to, text){
    var m = document.createElement("div");
    m.className = "mover";
    m.textContent = text;
    m.style.transitionDuration = (travel / 1000) + "s";
    m.style.left = (from.left - wb.left) + "px";
    m.style.top  = (from.top  - wb.top)  + "px";
    work.appendChild(m);
    requestAnimationFrame(function(){
      m.style.left = (to.left - wb.left) + "px";
      m.style.top  = (to.top  - wb.top)  + "px";
    });
    setTimeout(function(){ if (m.parentNode) m.parentNode.removeChild(m); }, travel);
  }

  fly(ra, rb, elA.textContent);
  fly(rb, ra, elB.textContent);
}

// ---------------------------------------------------------------------------
// The call stack: which quickSort()/partition() calls are open right now --
// provided. pushFrame/popFrame/markPartitioning are what your algorithm
// calls; renderStack is what draws them.
// ---------------------------------------------------------------------------

var callStack = [];   // innermost call is the last element

function renderStack(){
  var el = document.getElementById("stack");
  el.innerHTML = "";
  if (callStack.length === 0){
    var e = document.createElement("div");
    e.className = "empty";
    e.textContent = "empty";
    el.appendChild(e);
    return;
  }
  for (var i = 0; i < callStack.length; i++){
    var f = callStack[i];
    var row = document.createElement("div");
    var isTop = (i === callStack.length - 1);
    row.className = "frame" + (isTop ? " top" : "") + (f.partitioning ? " merging" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = isTop ? "▶" : "";
    row.appendChild(arrow);

    row.appendChild(document.createTextNode(
      (f.partitioning ? "partition" : "quickSort") + "(v, " + f.lo + ", " + f.hi + ")"));

    var lvl = document.createElement("span");
    lvl.className = "lvl";
    lvl.textContent = " d" + f.depth;
    row.appendChild(lvl);

    el.appendChild(row);
  }
}

function pushFrame(lo, hi, depth){
  callStack.push({ lo: lo, hi: hi, depth: depth, partitioning: false });
  renderStack();
}
function popFrame(){ callStack.pop(); renderStack(); }
// Swaps a frame's own label between quickSort(...) and partition(...) while
// that call's own partition step is running.
function markPartitioning(on){
  var f = callStack[callStack.length - 1];
  if (f){ f.partitioning = on; renderStack(); }
}
function clearStack(){ callStack = []; renderStack(); }

var comparisons = 0;
var swaps = 0;
var maxDepthSeen = 0;
var BASE_DELAY = 300;          // milliseconds at 1x
var speedFactor = 1;           // set by the slider

// Every pause goes through here, so dragging the slider mid-sort takes effect
// on the very next step instead of the next run.
var paused = false;
var running = false;

// Bumped by Reset. A sort already in flight is identified by the runId it
// started under, so pause() can tell it to stop instead of letting it keep
// drawing into a stage that has been cleared out from under it.
var runId = 0;
function Cancelled(){}

async function pause(fraction){
  var mine = runId;
  await sleep(Math.max(8, (BASE_DELAY * (fraction || 1)) / speedFactor));
  // Hold here while paused. Every await in the algorithm passes through this
  // function, so one flag freezes the whole sort wherever it happens to be.
  while (paused && runId === mine) await sleep(60);
  if (runId !== mine) throw new Cancelled();
}

function setPaused(on){
  paused = on;
  var b = document.getElementById("pauseBtn");
  b.textContent = on ? "Resume" : "Pause";
  if (!running) return;
  setStatus(on ? "Paused." : "Sorting...");
}

// ---------------------------------------------------------------------------
// The structure panel: the recursion tree -- provided primitives. TODO 1
// (below) is the only thing that has to create the root element they
// operate on; once it does, the rest of this section just works.
// ---------------------------------------------------------------------------

var ROW = 38;           // vertical gap between recursion levels, set per array size
var LEVELS = 1;         // how many rows fitTree has budgeted for
var NODE_H = 20;        // node height, used to anchor the edges
var MAX_SHOWN = 64;     // widest range that prints its values rather than a count
var nodes = {};         // "lo:hi" -> { el, spans[], lo, hi, depth }
var total = 0;          // how many numbers we are sorting
var VB_W = 1000;        // the edge SVG's fixed-width coordinate space

function nodeKey(lo, hi){ return lo + ":" + hi; }

// Where a node sits: centred on the middle of its closed range, not
// stretched across it.
function centreOf(lo, hi){ return ((lo + hi + 1) / 2) / total; }

function makeNode(values, lo, hi, depth){
  var k = nodeKey(lo, hi);
  if (nodes[k]) return nodes[k];

  var el = document.createElement("div");
  el.className = "node hidden";
  el.style.left = (centreOf(lo, hi) * 100) + "%";
  el.style.top  = (depth * ROW) + "px";

  var nums = document.createElement("div");
  nums.className = "nums";
  var spans = [];
  var width = hi - lo + 1;
  if (width > MAX_SHOWN){
    el.className += " summary";
    var s1 = document.createElement("span");
    s1.textContent = width + " values";
    nums.appendChild(s1);
  } else {
    for (var i = lo; i <= hi; i++){
      var sp = document.createElement("span");
      sp.textContent = values[i];
      nums.appendChild(sp);
      spans.push(sp);
    }
  }
  el.appendChild(nums);

  document.getElementById("stage").appendChild(el);
  nodes[k] = { el: el, spans: spans, lo: lo, hi: hi, depth: depth };
  return nodes[k];
}

// One SVG sits behind the nodes and holds every edge. The SVG uses a fixed
// 1000-wide coordinate space stretched to fit, so edge positions never
// depend on measuring the element -- which reads 0 before layout and changes
// when the window resizes.
function edgeLayer(){
  var stage = document.getElementById("stage");
  var svg = document.getElementById("edges");
  if (!svg){
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("id", "edges");
    svg.setAttribute("class", "edges");
    svg.setAttribute("preserveAspectRatio", "none");
    stage.insertBefore(svg, stage.firstChild);
  }
  svg.setAttribute("viewBox", "0 0 " + VB_W + " " + (LEVELS * ROW + NODE_H));
  return svg;
}

// Draw parent -> child as two short segments meeting at a shoulder, which is
// what makes it read as a tree rather than a pile of boxes. One side is
// routinely missing here: Lomuto's split point is wherever the pivot landed,
// so a lopsided input draws only one edge at this level.
function drawEdge(lo, p, hi, depth){
  var svg = edgeLayer();
  var px = centreOf(lo, hi) * VB_W;
  var py = depth * ROW + NODE_H;
  var shoulder = py + (ROW - NODE_H) / 2;

  var kids = [];
  if (p - 1 >= lo) kids.push([lo, p - 1]);
  if (p + 1 <= hi) kids.push([p + 1, hi]);

  kids.forEach(function(r){
    var cx = centreOf(r[0], r[1]) * VB_W;
    var cy = (depth + 1) * ROW;
    var d = "M" + px + "," + py + " V" + shoulder + " H" + cx + " V" + cy;
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    path.setAttribute("class", "edge");
    path.setAttribute("id", "e" + r[0] + "_" + r[1]);
    svg.appendChild(path);
    // The edge is drawn at the moment its split happens, so reveal it now.
    // Adding the class on the next frame lets the fade-in transition play.
    requestAnimationFrame(function(){ path.setAttribute("class", "edge on"); });
  });
}

function show(node, cls){
  if (!node) return;
  node.el.className = "node" + (cls ? " " + cls : "");
}

// Drop every "being compared" mark inside a node. Clearing at each step is
// what keeps a highlight from being left behind once the scan moves past it.
function clearMarks(node){
  if (!node) return;
  for (var m = 0; m < node.spans.length; m++) node.spans[m].className = "";
}

// Put the current values of this range into its node -- call this once,
// right when this node's own partition finishes, so the box shows the real
// post-partition order instead of the values it was created with.
function refresh(node, values){
  if (!node || node.spans.length === 0) return;
  for (var i = 0; i < node.spans.length; i++){
    node.spans[i].textContent = values[node.lo + i];
    node.spans[i].className = "";
  }
}

// Fit the tree to the array. A balanced binary recursion never needs more
// than log2(n) + 1 levels, but Lomuto's split point is wherever the pivot
// lands, and a sorted or reverse-sorted input drives the recursion n levels
// deep. The actual depth is not knowable before the sort runs, so this sizes
// rows for that worst case up front -- otherwise a degenerate run overflows
// its panel instead of just usually fitting.
function fitTree(n){
  LEVELS = Math.max(1, n);
  ROW = Math.min(46, Math.max(8, Math.floor(1800 / LEVELS)));
  MAX_SHOWN = 64;

  var stage = document.getElementById("stage");
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    var font = n <= 16 ? 10 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
    var padX = n <= 16 ? 6 : n <= 32 ? 4 : n <= 48 ? 3 : 1;
    root.style.setProperty("--nodeFont", font + "px");
    root.style.setProperty("--nodeGap", (n <= 16 ? 3 : n <= 48 ? 2 : 1) + "px");
    root.style.setProperty("--nodePadX", padX + "px");
    var padY = ROW >= 24 ? 3 : ROW >= 16 ? 2 : 1;
    root.style.setProperty("--nodePadY", padY + "px");
  }
  stage.style.height = (LEVELS * ROW + NODE_H) + "px";
}

// TODO 1. Draw the initial recursion tree into #stage: just the root node,
//   covering the whole array, ready for your algorithm to grow.
//     - clear #stage (document.getElementById("stage").innerHTML = "")
//     - reset the nodes lookup to {}, and set total = values.length
//     - call fitTree(total) so the rows are sized correctly for this input
//       before anything is drawn
//     - call makeNode(values, 0, total - 1, 0) to create the root, and pass
//       the node it returns to show(node, "") so it is visible
//   Get this working before anything else -- press Sort and see one box
//   appear holding every number. Everything below only matters once you can
//   see that.
function clearStage(values){

}

// The starter's draw(), kept so the page has something before Sort is pressed.
function draw(values){
  clearStage(values);
}

// ---------------------------------------------------------------------------
// Your code
// ---------------------------------------------------------------------------

// TODO 2. Partition the closed range [lo, hi] of v around v[hi] as the
//   pivot -- Lomuto's method. This is the same algorithm as
//   QuickSort::partition in Part A; see that file's comments for the exact
//   steps (remember pivot = v[hi]; walk j from lo to hi - 1 keeping i as the
//   right edge of the <= region; exchange and advance i when v[j] <= pivot;
//   finish by exchanging the pivot into place at i + 1). Two kinds of
//   addition here, on top of that algorithm:
//     - after each step, update the on-screen picture and await pause(...)
//       so the viewer can see it before the next step runs
//     - keep comparisons and swaps (the module-level counters setCounts()
//       reads) up to date as you go
//   Concretely, once you have `var node = nodes[nodeKey(lo, hi)];`:
//     - show(node, "splitting") while this node's own partition is running
//     - drawPartitionLane(v, lo, hi, i, j, pivotIndex) and setPointers(i, j)
//       whenever i or j changes, so the lane and the pointers always agree
//       with what the code just did (pivotIndex is wherever the pivot value
//       currently sits in v -- hi at first, i + 1 once the closing exchange
//       has placed it)
//     - setPivotReadout(pivot) once you know the pivot's value
//     - showPopup(v[j], pivot, took) to show the comparison, where took is
//       whether v[j] <= pivot
//     - when you exchange two elements, call swapCells(laneId, indexA,
//       indexB) -- both indices relative to lo -- before you change v
//       itself, so the animation shows the old values flying to their new
//       positions
//   Return the pivot's final index, same as Part A.
async function partition(v, lo, hi){

}

// TODO 3. Sort the closed range [lo, hi] of v -- both ends included. Same
//   algorithm as QuickSort::sort in Part A: partition, then recurse
//   strictly left of the pivot and strictly right of it, passing depth + 1
//   to each. Wrap it with the visible bookkeeping every recursive call in
//   this lab needs:
//     - pushFrame(lo, hi, depth) on the way in, popFrame() on every way out
//     - keep maxDepthSeen at the largest depth you have seen so far, and
//       call setCounts() when it changes
//     - if lo >= hi, this range is already sorted with no partition to run:
//       mark it done immediately with
//       show(nodes[nodeKey(lo, hi)], "sorted") and return
//     - otherwise: markPartitioning(true) before calling
//       partition(v, lo, hi), and markPartitioning(false) once it returns
//     - once you know p, the pivot's own index, its value is final right
//       now -- before either recursive call has run. Look up
//       node = nodes[nodeKey(lo, hi)], call refresh(node, v) so the node
//       shows the real post-partition order, then mark the pivot's own span
//       with node.spans[p - lo].className = "pivot"
//     - create the two child nodes with makeNode(v, lo, p - 1, depth + 1)
//       and makeNode(v, p + 1, hi, depth + 1) -- but only for a side that is
//       not empty (p - 1 >= lo, or p + 1 <= hi) -- and call
//       drawEdge(lo, p, hi, depth) to connect them to this node
//     - after both recursive calls return, the whole range is finally
//       sorted: show(node, "sorted")
//   await pause(...) after the steps above that change what is on screen, so
//   the sort is visible rather than instant.
async function quickSort(v, lo, hi, depth){

}

// ---------------------------------------------------------------------------
// Wiring -- provided.
// ---------------------------------------------------------------------------

document.getElementById("sortBtn").addEventListener("click", async function(){
  if (running) return;                 // ignore a second click mid-sort
  var values = readNumbers();
  if (values.length < 2){ setStatus("Give me at least two numbers."); return; }
  if (values.length > 64){ setStatus("Keep it to 64 numbers -- past that the tree is unreadable."); return; }

  running = true;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = false;
  document.getElementById("sortBtn").disabled = true;
  comparisons = 0; swaps = 0; maxDepthSeen = 0; setCounts();
  hidePopup(); clearWorkspace(); clearStack();
  clearStage(values);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await quickSort(values, 0, values.length - 1, 0);
  } catch (e) {
    // Reset was pressed mid-sort. Everything on screen has already been
    // cleared by the Reset handler, so just stop.
    if (e instanceof Cancelled) cancelled = true;
    else throw e;
  }

  if (cancelled) return;
  running = false;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = true;
  document.getElementById("sortBtn").disabled = false;
  setStatus("Done: " + values.join(", ") + "  (" + comparisons + " comparisons, " +
             swaps + " swaps, max depth " + maxDepthSeen + ")");
});

var SPEEDS = [0.25, 0.4, 0.6, 0.8, 1, 1.5, 2, 3, 5, 8];

function applySpeed(){
  var idx = Number(document.getElementById("speed").value) - 1;
  speedFactor = SPEEDS[idx];
  applyMotionSpeed();
  var label = (speedFactor < 1 ? speedFactor.toFixed(2).replace(/0$/, "")
                               : speedFactor.toFixed(1)) + "×";
  document.getElementById("speedLabel").textContent = label;
}

document.getElementById("speed").addEventListener("input", applySpeed);

document.getElementById("pauseBtn").addEventListener("click", function(){
  setPaused(!paused);
});

document.getElementById("resetBtn").addEventListener("click", function(){
  runId++;                             // abandon a sort that is still running
  running = false;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = true;
  document.getElementById("sortBtn").disabled = false;
  comparisons = 0; swaps = 0; maxDepthSeen = 0; setCounts();
  hidePopup();
  clearWorkspace(); clearStack();
  draw(readNumbers());
  setStatus("Ready.");
});

// Use assets/logo.png when it is there; otherwise fall back to a plain mark so
// the footer never shows a broken image.
(function(){
  var img = document.getElementById("brandLogo");
  if (!img) return;
  img.addEventListener("error", function(){
    img.className = "brandLogo missing";
    var mark = document.createElement("div");
    mark.className = "brandMark show";
    mark.textContent = "CS";
    if (img.parentNode) img.parentNode.insertBefore(mark, img);
  });
})();

applySpeed();
clearWorkspace();
clearStack();
draw(readNumbers());
