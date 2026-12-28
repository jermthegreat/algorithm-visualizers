// Quick Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws the same recursion tree merge sort draws, but the split point is
// wherever Lomuto's partition drops the pivot, not the midpoint -- so the two
// children are routinely unequal, sometimes wildly so. And unlike merge
// sort, whose nodes finish on the way back up (once the merge fills them
// in), a quick sort node finishes on the way down: the instant its pivot
// lands, before either child has even been created.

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

// Append one line to the running history, and mark it as the newest.
function addHistory(n, a, pivot, takeLeft, lo, hi){
  var list = document.getElementById("history");
  var placeholder = list.querySelector("li.empty");
  if (placeholder) list.removeChild(placeholder);
  var prev = list.querySelector("li.latest");
  if (prev) prev.className = "";

  var li = document.createElement("li");
  li.className = "latest";

  var num = document.createElement("span");
  num.className = "n";
  num.textContent = "#" + n;
  li.appendChild(num);

  li.appendChild(document.createTextNode(
    a + " ≤ " + pivot + "   in [" + lo + ".." + hi + "]"));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = takeLeft ? "≤ pivot" : "> pivot";
  li.appendChild(took);

  list.appendChild(li);
  list.scrollTop = list.scrollHeight;
}

function clearHistory(){
  var list = document.getElementById("history");
  list.innerHTML = "";
  var li = document.createElement("li");
  li.className = "empty";
  li.textContent = "No comparisons yet.";
  list.appendChild(li);
}

// ---------------------------------------------------------------------------
// The workspace: the Lomuto partition lane over v[lo..hi], and the pivot
// ---------------------------------------------------------------------------

// Draw the closed slice [lo, hi] as one lane with three regions: <= pivot
// (settled, left of i), > pivot (settled, right of i but left of j), and
// unexamined (right of j -- the scan has not reached it yet). j is null once
// the scan itself has finished, which folds everything past i straight into
// the "> pivot" region with no "unseen" cells left over. pivotIdx is wherever
// the pivot actually sits in v right now -- v[hi] at first, v[i + 1] once
// partition's closing swap has placed it.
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
// one value travelling into an empty slot the way merge sort's move is.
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
// The call stack: which sort()/partition() calls are open right now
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
// that call's own partition step is running, the same way merge sort's
// markMerging flips a frame from sort(...) to merge(...).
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

var ROW = 38;           // vertical gap between recursion levels, set per array size
var LEVELS = 1;         // how many rows fitTree has budgeted for
// How deep the tree has actually gone. ROW is sized for the worst case so a
// node never has to move once placed, but the PANEL only needs to be as tall
// as the deepest node so far -- reserving all n levels up front leaves a
// balanced sort sitting in a mostly empty box.
var deepestSeen = 0;
var NODE_H = 20;        // node height, used to anchor the edges
var MAX_SHOWN = 64;     // widest range that prints its values rather than a count
var nodes = {};         // "lo:hi" -> { el, spans[], lo, hi, depth }
var total = 0;          // how many numbers we are sorting

// ---------------------------------------------------------------------------
// The C++ listing, and highlighting whichever line is running
// ---------------------------------------------------------------------------

// Exactly the code from Part A. Line numbers here are the array indices + 1,
// which is what highlight() takes.
var CPP = [
  "void QuickSort::sort(std::vector<int>& v, int lo, int hi, int depth){",
  "  if (depth > maxDepth_) maxDepth_ = depth;",
  "  if (lo >= hi) return;",
  "  int p = partition(v, lo, hi);",
  "  sort(v, lo, p - 1, depth + 1);",
  "  sort(v, p + 1, hi, depth + 1);",
  "}",
  "",
  "int QuickSort::partition(std::vector<int>& v, int lo, int hi){",
  "  int pivot = v[hi];",
  "  int i = lo - 1;",
  "  for (int j = lo; j < hi; ++j){",
  "    ++comparisons_;",
  "    if (v[j] <= pivot){",
  "      ++i;",
  "      if (i != j){",
  "        std::swap(v[i], v[j]);",
  "        ++swaps_;",
  "      }",
  "    }",
  "  }",
  "  if (i + 1 != hi){",
  "    std::swap(v[i + 1], v[hi]);",
  "    ++swaps_;",
  "  }",
  "  return i + 1;",
  "}"
];

function renderCode(){
  var pre = document.getElementById("code");
  pre.innerHTML = "";
  for (var i = 0; i < CPP.length; i++){
    var line = document.createElement("span");
    line.className = "ln";
    line.id = "ln" + (i + 1);
    var no = document.createElement("span");
    no.className = "no";
    no.textContent = (i + 1);
    line.appendChild(no);
    line.appendChild(document.createTextNode(CPP[i]));
    pre.appendChild(line);
  }
}

// Light up one or more line numbers and clear the rest.
function highlight(lines){
  for (var i = 1; i <= CPP.length; i++){
    var el = document.getElementById("ln" + i);
    if (el) el.className = "ln";
  }
  (lines || []).forEach(function(n){
    var el = document.getElementById("ln" + n);
    if (el) el.className = "ln on";
  });
}

// ---------------------------------------------------------------------------
// Drawing the tree
// ---------------------------------------------------------------------------

// The stage and the SVG share one coordinate space -- the viewBox is stretched
// to the element with preserveAspectRatio="none", so they must agree exactly or
// every edge skews. This is that shared number.
function stageHeight(){ return (deepestSeen + 1) * ROW + NODE_H; }

// Called as each node is placed. Grows the panel when the tree outgrows it.
function growStage(depth){
  if (depth <= deepestSeen) return;
  deepestSeen = Math.min(depth, LEVELS - 1);
  var stage = document.getElementById("stage");
  if (stage) stage.style.height = stageHeight() + "px";
  var svg = document.getElementById("edges");
  if (svg) svg.setAttribute("viewBox", "0 0 " + VB_W + " " + stageHeight());
}

function nodeKey(lo, hi){ return lo + ":" + hi; }

// Where a node sits: centred on the middle of its closed range, not
// stretched across it. (lo + hi + 1) / 2 is the midpoint of the equivalent
// half-open range [lo, hi + 1) -- the same formula merge sort uses, adjusted
// for the fact that quick sort's hi is inclusive.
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
  growStage(depth);
  nodes[k] = { el: el, spans: spans, lo: lo, hi: hi, depth: depth };
  return nodes[k];
}

// One SVG sits behind the nodes and holds every edge. The SVG uses a fixed
// 1000-wide coordinate space stretched to fit, so edge positions never
// depend on measuring the element -- which reads 0 before layout and changes
// when the window resizes.
var VB_W = 1000;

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
  svg.setAttribute("viewBox", "0 0 " + VB_W + " " + stageHeight());
  return svg;
}

// Draw parent -> child as two short segments meeting at a shoulder, which is
// what makes it read as a tree rather than a pile of boxes. Unlike merge
// sort, one side is routinely missing here: Lomuto's split point is wherever
// the pivot landed, so a lopsided input draws only one edge at this level --
// and that missing edge is exactly what makes the lopsidedness visible.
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

// Put the current values of this range into its node -- called once, right
// when this node's own partition finishes, so the box shows the real
// post-partition order instead of the values it was created with.
function refresh(node, values){
  if (!node || node.spans.length === 0) return;
  for (var i = 0; i < node.spans.length; i++){
    node.spans[i].textContent = values[node.lo + i];
    node.spans[i].className = "";
  }
}

// Fit the tree to the array. Merge sort always halves evenly, so it never
// needs more than log2(n) + 1 levels; Lomuto's split point is wherever the
// pivot lands, and a sorted or reverse-sorted input drives the recursion n
// levels deep with one child empty at every level. The actual depth is not
// knowable before the sort runs, so rows are sized for that worst case up
// front rather than for whatever depth this particular input happens to
// reach -- which is what keeps a degenerate run from spilling out of its
// panel instead of just usually fitting.
function fitTree(n){
  LEVELS = Math.max(1, n);
  ROW = Math.min(46, Math.max(8, Math.floor(1800 / LEVELS)));
  MAX_SHOWN = 64;   // every size this lab allows fits at n leaves, so this
                     // guards only the unexpected, same as merge sort's

  var stage = document.getElementById("stage");
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    var font = n <= 16 ? 10 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
    var padX = n <= 16 ? 6 : n <= 32 ? 4 : n <= 48 ? 3 : 1;
    root.style.setProperty("--nodeFont", font + "px");
    root.style.setProperty("--nodeGap", (n <= 16 ? 3 : n <= 48 ? 2 : 1) + "px");
    root.style.setProperty("--nodePadX", padX + "px");
    // Rows shrink toward the worst case, so node padding has to shrink with
    // them -- otherwise a long thin chain overlaps its own neighbours above
    // and below well before it runs out of horizontal room.
    var padY = ROW >= 24 ? 3 : ROW >= 16 ? 2 : 1;
    root.style.setProperty("--nodePadY", padY + "px");
  }
  deepestSeen = 0;
  stage.style.height = stageHeight() + "px";
}

function clearStage(values){
  document.getElementById("stage").innerHTML = "";
  nodes = {};
  total = values.length;
  fitTree(values.length);
  var root = makeNode(values, 0, values.length - 1, 0);
  show(root, "");
}

// The starter's draw(), kept so the page has something before Sort is pressed.
function draw(values){
  clearStage(values);
}

// ---------------------------------------------------------------------------
// Quick sort
// ---------------------------------------------------------------------------

async function partition(v, lo, hi){
  var node = nodes[nodeKey(lo, hi)];
  show(node, "splitting");

  highlight([9]);                       // entering partition()
  await pause(1/2);

  highlight([10]);
  var pivot = v[hi];
  setPivotReadout(pivot);
  drawPartitionLane(v, lo, hi, lo - 1, null, hi);
  await pause(1/2);

  highlight([11]);
  var i = lo - 1;
  setPointers(i, null);
  await pause(1/2);

  for (var j = lo; j < hi; j++){
    highlight([12]);                    // loop condition / next j
    setPointers(i, j);
    drawPartitionLane(v, lo, hi, i, j, hi);
    clearMarks(node);
    if (node.spans[j - lo]) node.spans[j - lo].className = "comparing";
    await pause(1/2);

    highlight([13]);
    comparisons++; setCounts();
    await pause(1/4);

    highlight([14]);
    var takeLeft = (v[j] <= pivot);
    showPopup(v[j], pivot, takeLeft);
    addHistory(comparisons, v[j], pivot, takeLeft, lo, hi);
    await pause(1);

    if (takeLeft){
      highlight([15]);
      i++;
      setPointers(i, j);
      drawPartitionLane(v, lo, hi, i, j, hi);
      await pause(1/3);

      highlight([16]);
      await pause(1/4);

      if (i !== j){
        highlight([17]);
        swapCells("laneSlice", i - lo, j - lo);
        await pause(1/2);

        var tmp = v[i]; v[i] = v[j]; v[j] = tmp;
        swaps++;
        highlight([18]);
        setCounts();
        drawPartitionLane(v, lo, hi, i, j, hi);
        await pause(1/3);
      }
    }

    clearMarks(node);
    hidePopup();
  }

  highlight([22]);                      // the closing swap that seats the pivot
  drawPartitionLane(v, lo, hi, i, null, hi);
  await pause(1/3);

  if (i + 1 !== hi){
    highlight([23]);
    swapCells("laneSlice", i + 1 - lo, hi - lo);
    await pause(1/2);

    var t2 = v[i + 1]; v[i + 1] = v[hi]; v[hi] = t2;
    swaps++;
    highlight([24]);
    setCounts();
    await pause(1/3);
  }

  var p = i + 1;
  drawPartitionLane(v, lo, hi, i, null, p);
  setPivotReadout(v[p]);
  highlight([26]);
  await pause(1/3);

  hidePopup();
  return p;
}

async function quickSort(v, lo, hi, depth){
  pushFrame(lo, hi, depth);

  highlight([2]);                       // record this call's own depth
  if (depth > maxDepthSeen){ maxDepthSeen = depth; setCounts(); }
  await pause(1/3);

  highlight([3]);                       // base case: 0 or 1 elements
  await pause(1/3);
  if (lo >= hi){
    // A leaf is already sorted the moment it is reached -- there is no
    // partition to run, so it is final immediately, same as a landed pivot.
    show(nodes[nodeKey(lo, hi)], "sorted");
    popFrame();
    return;
  }

  highlight([4]);
  markPartitioning(true);
  await pause(1/3);
  var p = await partition(v, lo, hi);
  markPartitioning(false);

  // The pivot has landed: this node's split point is now known, and the
  // pivot's own value is final -- before either child has even been created.
  // Merge sort's nodes finish the opposite way, coming back up once their
  // merge fills them in; this is the inversion the whole lab is about.
  var node = nodes[nodeKey(lo, hi)];
  refresh(node, v);
  if (node.spans[p - lo]) node.spans[p - lo].className = "pivot";
  show(node, "");

  if (p - 1 >= lo) makeNode(v, lo, p - 1, depth + 1);
  if (p + 1 <= hi) makeNode(v, p + 1, hi, depth + 1);
  drawEdge(lo, p, hi, depth);
  await pause(1/2);

  highlight([5]);                       // sort strictly left of the pivot
  await pause(1/3);
  await quickSort(v, lo, p - 1, depth + 1);

  highlight([6]);                       // sort strictly right of the pivot
  await pause(1/3);
  await quickSort(v, p + 1, hi, depth + 1);

  // Both halves are done: only now is the whole range finally sorted. The
  // real work already happened on the way down, at the pivot -- this is
  // just bookkeeping.
  show(node, "sorted");
  popFrame();
}

// ---------------------------------------------------------------------------
// Wiring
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
  clearHistory(); hidePopup(); clearWorkspace(); clearStack();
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
  highlight([]); hidePopup();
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
  highlight([]); hidePopup();
  clearHistory(); clearWorkspace(); clearStack();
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
renderCode();
clearHistory();
clearWorkspace();
clearStack();
draw(readNumbers());
