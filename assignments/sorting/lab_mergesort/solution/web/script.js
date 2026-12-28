// Merge Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws the recursion tree: the array splits into branches on the way down,
// then each node fills in with its sorted values on the way back up.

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
function setCount(n){ document.getElementById("count").textContent = n; }

// Pop the current comparison up over the tree.
function showPopup(a, b, tookLeft){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  var main = document.createTextNode(a + "  \u2264  " + b + " ?");
  el.appendChild(main);
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = tookLeft ? "yes \u2192 take from the left"
                           : "no \u2192 take from the right";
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
function addHistory(n, a, b, tookLeft, lo, hi){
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
    a + " \u2264 " + b + "   in [" + lo + ".." + (hi - 1) + "]"));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = tookLeft ? "took " + a : "took " + b;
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
// The merge workspace: the L and R vectors the C++ builds, and v being filled
// ---------------------------------------------------------------------------

// Draw one lane. `cells` are the values, `head` is the index the code is
// currently looking at, `used` is how many have been consumed already.
function drawLane(id, values, cls, head, used){
  var lane = document.getElementById(id);
  lane.innerHTML = "";
  for (var i = 0; i < values.length; i++){
    var c = document.createElement("div");
    var k = "wcell " + cls;
    if (values[i] === null || values[i] === undefined) k += " empty";
    else if (i === head) k += " head";
    else if (used !== undefined && i < used) k += " used";
    c.className = k;
    c.textContent = (values[i] === null || values[i] === undefined) ? "." : values[i];
    lane.appendChild(c);
  }
}

function setPointers(i, j, k){
  document.getElementById("ptrI").textContent = "i = " + i;
  document.getElementById("ptrJ").textContent = "j = " + j;
  document.getElementById("ptrK").textContent = "k = " + k;
}

function clearWorkspace(){
  ["laneL","laneR","laneV"].forEach(function(id){
    document.getElementById(id).innerHTML = "";
  });
  setPointers(0, 0, 0);
}

// Send a value from its cell in L or R across to its slot in v.
function moveValue(fromLaneId, fromIndex, toIndex, value){
  var work = document.querySelector(".work");
  var src = document.getElementById(fromLaneId).children[fromIndex];
  var dst = document.getElementById("laneV").children[toIndex];
  if (!src || !dst || !work) return;
  var wb = work.getBoundingClientRect();
  var sb = src.getBoundingClientRect();
  var db = dst.getBoundingClientRect();

  // travel time tracks the slider, so the value never lags the algorithm
  var travel = Math.max(40, 280 / speedFactor);

  var m = document.createElement("div");
  m.className = "mover";
  m.textContent = value;
  m.style.transitionDuration = (travel / 1000) + "s";
  m.style.left = (sb.left - wb.left) + "px";
  m.style.top  = (sb.top  - wb.top)  + "px";
  work.appendChild(m);

  requestAnimationFrame(function(){
    m.style.left = (db.left - wb.left) + "px";
    m.style.top  = (db.top  - wb.top)  + "px";
  });
  setTimeout(function(){ if (m.parentNode) m.parentNode.removeChild(m); }, travel);
}

// ---------------------------------------------------------------------------
// The call stack: which sort() calls are open right now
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
    row.className = "frame" + (isTop ? " top" : "") + (f.merging ? " merging" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = isTop ? "\u25B6" : "";
    row.appendChild(arrow);

    row.appendChild(document.createTextNode(
      (f.merging ? "merge" : "sort") + "(v, " + f.lo + ", " +
      (f.merging ? f.mid + ", " : "") + f.hi + ")"));

    var lvl = document.createElement("span");
    lvl.className = "lvl";
    lvl.textContent = " d" + f.depth;
    row.appendChild(lvl);

    el.appendChild(row);
  }
}

function pushFrame(lo, hi, depth){
  callStack.push({ lo: lo, hi: hi, depth: depth, merging: false });
  renderStack();
}
function popFrame(){ callStack.pop(); renderStack(); }
function markMerging(mid){
  var f = callStack[callStack.length - 1];
  if (f){ f.merging = true; f.mid = mid; renderStack(); }
}
function clearStack(){ callStack = []; renderStack(); }

var comparisons = 0;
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
var ROW = 38;          // vertical gap between recursion levels, set per array size
var LEAF_PX = 0;       // how wide one leaf node gets, drives font size
var NODE_H = 20;       // node height, used to anchor the edges
var MAX_SHOWN = 16;    // widest range that prints its values rather than a count
var nodes = {};        // "lo:hi" -> { el, nums[], lo, hi, depth }
var total = 0;         // how many numbers we are sorting

// ---------------------------------------------------------------------------
// The C++ listing, and highlighting whichever line is running
// ---------------------------------------------------------------------------

// Exactly the code from Part A. Line numbers here are the array indices + 1,
// which is what highlight() takes.
var CPP = [
  "void MergeSort::sort(std::vector<int>& v, int lo, int hi){",
  "  if (hi - lo < 2) return;",
  "  int mid = lo + (hi - lo) / 2;",
  "  sort(v, lo, mid);",
  "  sort(v, mid, hi);",
  "  merge(v, lo, mid, hi);",
  "}",
  "",
  "void MergeSort::merge(std::vector<int>& v, int lo, int mid, int hi){",
  "  std::vector<int> L(v.begin() + lo,  v.begin() + mid);",
  "  std::vector<int> R(v.begin() + mid, v.begin() + hi);",
  "  size_t i = 0, j = 0;",
  "  int k = lo;",
  "  while (i < L.size() && j < R.size()){",
  "    comparisons_++;",
  "    if (L[i] <= R[j]) v[k++] = L[i++];",
  "    else              v[k++] = R[j++];",
  "  }",
  "  while (i < L.size()) v[k++] = L[i++];   // no comparisons",
  "  while (j < R.size()) v[k++] = R[j++];   // no comparisons",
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

function nodeKey(lo, hi){ return lo + ":" + hi; }

// Where a node sits: centred on the middle of its range, not stretched across it.
function centreOf(lo, hi){ return ((lo + hi) / 2) / total; }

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
  // A node wide enough to print every value would run off the page near the
  // root, so past a threshold print the count instead. The leaves and the
  // small merges -- where the numbers matter -- still show them.
  var width = hi - lo;
  if (width > MAX_SHOWN){
    el.className += " summary";
    var s1 = document.createElement("span");
    s1.textContent = width + " values";
    nums.appendChild(s1);
  } else {
    for (var i = lo; i < hi; i++){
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

// One SVG sits behind the nodes and holds every edge.
// The SVG uses a fixed 1000-wide coordinate space stretched to fit, so edge
// positions never depend on measuring the element -- which reads 0 before
// layout and changes when the window resizes.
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
  var levels = Math.ceil(Math.log2(total)) + 1;
  svg.setAttribute("viewBox", "0 0 " + VB_W + " " + (levels * ROW + NODE_H));
  return svg;
}

// Draw parent -> child as two short segments meeting at a shoulder, which is
// what makes it read as a tree rather than a pile of boxes.
function drawEdge(lo, mid, hi, depth){
  var svg = edgeLayer();
  var px = centreOf(lo, hi) * VB_W;
  var py = depth * ROW + NODE_H;
  var shoulder = py + (ROW - NODE_H) / 2;

  [[lo, mid], [mid, hi]].forEach(function(r){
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

// Drop every "being compared" mark inside a node. Clearing both children at
// each step is what keeps a highlight from being left behind when one half
// runs out and the loop exits with a value still flagged.
function clearMarks(node){
  if (!node) return;
  for (var m = 0; m < node.spans.length; m++) node.spans[m].className = "";
}

// Put the current values of this range into its node.
function refresh(node, values){
  if (node.spans.length === 0) return;   // a summary node has nothing to refresh
  for (var i = 0; i < node.spans.length; i++){
    node.spans[i].textContent = values[node.lo + i];
    node.spans[i].className = "";
  }
}

// Fit the tree to the array: deeper trees get shorter rows, and once a leaf
// is too narrow to hold a number the values are hidden and nodes become bars.
function fitTree(n){
  var levels = Math.ceil(Math.log2(n)) + 1;
  ROW = Math.min(46, Math.max(30, Math.floor(260 / levels)));
  // Values fit at every size we allow, so this only guards the unexpected.
  MAX_SHOWN = 64;

  var stage = document.getElementById("stage");
  var width = (stage.getBoundingClientRect && stage.getBoundingClientRect().width) || 1188;
  if (!width) width = 1188;
  LEAF_PX = width / n;

  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    // a leaf must fit one number; the root shows n of them, so size to the root
    // Sized so sibling nodes never collide: at n=64 the leaves sit 19px apart,
    // so a leaf has to render in less than that.
    var font = n <= 16 ? 10 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
    var padX = n <= 16 ? 6 : n <= 32 ? 4 : n <= 48 ? 3 : 1;
    root.style.setProperty("--nodeFont", font + "px");
    root.style.setProperty("--nodeGap", (n <= 16 ? 3 : n <= 48 ? 2 : 1) + "px");
    root.style.setProperty("--nodePadX", padX + "px");
  }
  stage.style.height = (levels * ROW + NODE_H) + "px";
}

function clearStage(values){
  document.getElementById("stage").innerHTML = "";
  nodes = {};
  total = values.length;
  fitTree(values.length);
  var root = makeNode(values, 0, values.length, 0);
  show(root, "");
}

// The starter's draw(), kept so the page has something before Sort is pressed.
function draw(values){
  clearStage(values);
}

// ---------------------------------------------------------------------------
// Merge sort
// ---------------------------------------------------------------------------

async function merge(v, lo, mid, hi, depth){
  var parent = nodes[nodeKey(lo, hi)];
  var left   = nodes[nodeKey(lo, mid)];
  var right  = nodes[nodeKey(mid, hi)];
  show(parent, "merging");

  highlight([9]);                       // entering merge()
  await pause(1/2);

  // line 10-11: the two temporary vectors get built
  var L = v.slice(lo, mid);
  var R = v.slice(mid, hi);
  var out = [];
  for (var z = 0; z < (hi - lo); z++) out.push(null);
  highlight([10, 11]);
  drawLane("laneL", L, "lft", -1, 0);
  drawLane("laneR", R, "rgt", -1, 0);
  drawLane("laneV", out, "", -1, 0);
  await pause(1);

  // line 12-13: the three indices
  var i = 0, j = 0, k = lo;
  highlight([12, 13]);
  setPointers(i, j, k);
  await pause(1/2);

  while (i < L.length && j < R.length){
    highlight([14]);                    // loop condition
    drawLane("laneL", L, "lft", i, i);
    drawLane("laneR", R, "rgt", j, j);
    drawLane("laneV", out, "", -1, 0);
    setPointers(i, j, k);
    await pause(1/2);

    // line 15-16: compare the two heads
    clearMarks(left); clearMarks(right);
    if (left.spans[i])  left.spans[i].className  = "comparing";
    if (right.spans[j]) right.spans[j].className = "comparing";
    highlight([15, 16]);
    var takeLeft = (L[i] <= R[j]);
    showPopup(L[i], R[j], takeLeft);
    await pause(1);

    comparisons++;
    setCount(comparisons);
    addHistory(comparisons, L[i], R[j], takeLeft, lo, hi);

    // line 16 or 17: whichever branch actually runs
    highlight([takeLeft ? 16 : 17]);
    var value = takeLeft ? L[i] : R[j];
    var slot  = k - lo;
    moveValue(takeLeft ? "laneL" : "laneR", takeLeft ? i : j, slot, value);
    await pause(1/2);

    out[slot] = value;
    v[k] = value;
    if (takeLeft) i++; else j++;
    k++;

    clearMarks(left); clearMarks(right);
    drawLane("laneL", L, "lft", i, i);
    drawLane("laneR", R, "rgt", j, j);
    drawLane("laneV", out, "", -1, 0);
    var justPlaced = document.getElementById("laneV").children[slot];
    if (justPlaced) justPlaced.className = "wcell landed";
    setPointers(i, j, k);
    refresh(parent, v);
    hidePopup();
    await pause(1/3);
  }

  // line 19: whatever is left of L, copied with no comparison
  while (i < L.length){
    highlight([19]);
    var s1 = k - lo;
    moveValue("laneL", i, s1, L[i]);
    await pause(1/3);
    out[s1] = L[i]; v[k] = L[i]; i++; k++;
    drawLane("laneL", L, "lft", i, i);
    drawLane("laneV", out, "", -1, 0);
    setPointers(i, j, k);
    refresh(parent, v);
    await pause(1/4);
  }
  // line 20: whatever is left of R, same
  while (j < R.length){
    highlight([20]);
    var s2 = k - lo;
    moveValue("laneR", j, s2, R[j]);
    await pause(1/3);
    out[s2] = R[j]; v[k] = R[j]; j++; k++;
    drawLane("laneR", R, "rgt", j, j);
    drawLane("laneV", out, "", -1, 0);
    setPointers(i, j, k);
    refresh(parent, v);
    await pause(1/4);
  }

  clearMarks(left); clearMarks(right);
  refresh(parent, v);
  highlight([21]);                      // merge() returns
  show(parent, "sorted");
  show(left, "sorted");
  show(right, "sorted");
  await pause(1/3);
}

async function mergeSort(v, lo, hi, depth){
  pushFrame(lo, hi, depth);
  highlight([2]);            // base case check
  await pause(1/3);
  if (hi - lo < 2){ popFrame(); return; }
  highlight([3]);            // find the midpoint
  var mid = lo + Math.floor((hi - lo) / 2);
  await pause(1/3);

  // going down: branch this node into two children
  show(nodes[nodeKey(lo, hi)], "splitting");
  var l = makeNode(v, lo, mid, depth + 1);
  var r = makeNode(v, mid, hi, depth + 1);
  drawEdge(lo, mid, hi, depth);
  await pause(1/2);
  show(l, "");
  show(r, "");
  await pause(1/2);

  highlight([4]);            // sort the left half
  await pause(1/3);
  await mergeSort(v, lo, mid, depth + 1);

  highlight([5]);            // sort the right half
  await pause(1/3);
  await mergeSort(v, mid, hi, depth + 1);

  // coming back up: merge them
  highlight([6]);
  markMerging(mid);
  await pause(1/3);
  await merge(v, lo, mid, hi, depth);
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
  comparisons = 0; setCount(0);
  clearHistory(); hidePopup(); clearWorkspace(); clearStack();
  clearStage(values);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await mergeSort(values, 0, values.length, 0);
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
  setStatus("Done: " + values.join(", ") + "  (" + comparisons + " comparisons)");
});

var SPEEDS = [0.25, 0.4, 0.6, 0.8, 1, 1.5, 2, 3, 5, 8];

function applySpeed(){
  var idx = Number(document.getElementById("speed").value) - 1;
  speedFactor = SPEEDS[idx];
  applyMotionSpeed();
  var label = (speedFactor < 1 ? speedFactor.toFixed(2).replace(/0$/, "")
                               : speedFactor.toFixed(1)) + "\u00d7";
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
  comparisons = 0; setCount(0);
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
