// Heap Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws one array twice: as a binary tree, and as a row of cells. Index k in
// the array and node k in the tree are the same thing, so every mark this file
// makes is written to both of them by the same line of code -- see setMark()
// and paintMarks(). That linkage is the lab; a heap is an array, and nobody
// believes it until they watch one value light up in two places at once.
//
// The sort runs in two visibly different phases: build the heap bottom up
// (cheap, O(n)), then pull the maximum off the top n-1 times (O(n log n)).
// Both phases sift values down the same tree, so both drive the same picture.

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

var comparisons = 0;
var swaps = 0;
var buildComparisons = 0;
var buildSwaps = 0;
var extractComparisons = 0;
var extractSwaps = 0;
var phase = "";                // "build" | "extract"

function setCounts(){
  // The C++ works the split out by subtraction: whatever was counted before
  // the build-phase snapshot belongs to the build, whatever comes after it
  // belongs to the extraction. Deriving it the same way here -- instead of
  // keeping four independent counters and hoping they stay in step -- is what
  // makes the two implementations agree by construction.
  if (phase === "build"){
    buildComparisons = comparisons;
    buildSwaps = swaps;
  } else {
    extractComparisons = comparisons - buildComparisons;
    extractSwaps = swaps - buildSwaps;
  }
  document.getElementById("comparisons").textContent = comparisons;
  document.getElementById("swaps").textContent = swaps;
  document.getElementById("buildComparisons").textContent = buildComparisons;
  document.getElementById("buildSwaps").textContent = buildSwaps;
  document.getElementById("extractComparisons").textContent = extractComparisons;
  document.getElementById("extractSwaps").textContent = extractSwaps;
}

// Pop the current comparison up over the two views.
function showPopup(a, op, b, verdict){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  el.appendChild(document.createTextNode(a + "  " + op + "  " + b + " ?"));
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = verdict;
  el.appendChild(v);
  el.className = "popup show";
}

function hidePopup(){
  document.getElementById("popup").className = "popup";
}

// Node and cell transitions are set in CSS at a fixed duration; at high speed
// they would trail the algorithm, so scale them with the slider too.
function applyMotionSpeed(){
  var t = Math.max(60, 330 / speedFactor) / 1000;
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--moveTime", t + "s");
  }
}

function reducedMotion(){
  return !!(typeof window !== "undefined" && window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

// Append one line to the running history, and mark it as the newest.
function addHistory(n, ph, expr, verdict){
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

  var tag = document.createElement("span");
  tag.className = "ph " + ph;
  tag.textContent = ph;
  li.appendChild(tag);

  li.appendChild(document.createTextNode(expr));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = verdict;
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
// The workspace: the sift-down triple, and the path the value has sunk along
// ---------------------------------------------------------------------------

// One cell of the triple. `idx` is the array index it stands for, so the
// workspace never shows a bare value the viewer then has to locate.
function setCell(id, idx, value, cls){
  var el = document.getElementById(id);
  el.innerHTML = "";
  if (value === null || value === undefined){
    el.className = "tcell empty";
    el.appendChild(document.createTextNode("\u2014"));
    var none = document.createElement("span");
    none.className = "ti";
    none.textContent = (idx === null || idx === undefined) ? "" : "no v[" + idx + "]";
    el.appendChild(none);
    return;
  }
  el.className = "tcell" + (cls ? " " + cls : "");
  el.appendChild(document.createTextNode(String(value)));
  var t = document.createElement("span");
  t.className = "ti";
  t.textContent = "v[" + idx + "]";
  el.appendChild(t);
}

// The three cells sift-down works on: parent k and its children 2k+1, 2k+2.
// A child past the end of the heap is drawn as an empty slot rather than left
// out, because "this node has only one child" is a case the student has to
// handle and an absent cell would hide it.
function setTriple(v, k, left, right, n, chosen){
  setCell("cellK", k, (k >= 0 && k < n) ? v[k] : null, "parent");
  setCell("cellL", left, (left >= 0 && left < n) ? v[left] : null,
          chosen === left ? "chosen" : "child");
  setCell("cellR", right, (right >= 0 && right < n) ? v[right] : null,
          chosen === right ? "chosen" : "child");
}

function setVerdict(glyph, swapping){
  var el = document.getElementById("cmpVerdict");
  el.textContent = glyph;
  el.className = "pairArrow" + (swapping ? " swap" : "");
}

function setNote(text){
  document.getElementById("tripleNote").textContent = text;
}

// Draw the sink path: the indices this value has passed through, in order.
// Kept for the whole sift-down rather than redrawn per step, because "one path
// down the tree" is the cost argument for the entire algorithm and a viewer
// who only ever sees the current step never sees the path.
function drawLane(id, path, head){
  var lane = document.getElementById(id);
  lane.innerHTML = "";
  for (var i = 0; i < path.length; i++){
    if (i > 0){
      var sep = document.createElement("span");
      sep.className = "lanesep";
      sep.textContent = "\u2193";
      lane.appendChild(sep);
    }
    var c = document.createElement("div");
    c.className = "wcell" + (i === head ? " head" : "");
    c.textContent = path[i];
    lane.appendChild(c);
  }
}

function setPointers(k, n){
  document.getElementById("ptrK").textContent = "k = " + (k === null ? "\u2014" : k);
  document.getElementById("ptrN").textContent = "n = " + n;
}

function clearWorkspace(){
  setCell("cellK", null, null, "");
  setCell("cellL", null, null, "");
  setCell("cellR", null, null, "");
  setVerdict("\u2014", false);
  setNote("Nothing sinking yet.");
  document.getElementById("lanePath").innerHTML = "";
  setPointers(null, 0);
}

// ---------------------------------------------------------------------------
// The state panel: which siftDown() calls are open, and which phase we are in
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
    row.className = "frame" + (isTop ? " top" : "") + (f.sinking ? " sinking" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = isTop ? "\u25b6" : "";
    row.appendChild(arrow);

    row.appendChild(document.createTextNode(
      "siftDown(v, " + f.k + ", " + f.n + ")"));

    var lvl = document.createElement("span");
    lvl.className = "lvl";
    lvl.textContent = " d" + f.depth;
    row.appendChild(lvl);

    el.appendChild(row);
  }
}

function pushFrame(k, n, depth){
  callStack.push({ k: k, n: n, depth: depth, sinking: false });
  renderStack();
}
function popFrame(){ callStack.pop(); renderStack(); }
// The frame is marked the moment its value is known to be sinking, so the
// stack shows why the next frame is about to open.
function markSinking(){
  var f = callStack[callStack.length - 1];
  if (f){ f.sinking = true; renderStack(); }
}
function clearStack(){ callStack = []; renderStack(); }

// The phase indicator lives with the call stack because they answer the same
// question: what is the algorithm doing right now.
function setPhase(name, title, detail){
  phase = name;
  var band = document.getElementById("phaseBand");
  band.className = "phaseBand" + (name ? " " + name : "");
  band.innerHTML = "";
  var b = document.createElement("b");
  b.textContent = title;
  band.appendChild(b);
  band.appendChild(document.createTextNode(detail || ""));
  var views = document.getElementById("views");
  if (views) views.className = "views" + (name ? " " + name : "");
}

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
// The C++ listing, and highlighting whichever line is running
// ---------------------------------------------------------------------------

// Exactly the code from Part A. Line numbers here are the array indices + 1,
// which is what highlight() takes.
var CPP = [
  "void HeapSort::sort(std::vector<int>& v){",
  "  comparisons_ = 0;",
  "  swaps_ = 0;",
  "  int n = (int)v.size();",
  "  buildHeap(v, n);",
  "  buildComparisons_ = comparisons_;",
  "  buildSwaps_ = swaps_;",
  "  for (int end = n - 1; end > 0; --end){",
  "    swap(v, 0, end);",
  "    siftDown(v, 0, end);",
  "  }",
  "  extractComparisons_ = comparisons_ - buildComparisons_;",
  "  extractSwaps_ = swaps_ - buildSwaps_;",
  "}",
  "",
  "void HeapSort::buildHeap(std::vector<int>& v, int n){",
  "  for (int k = n / 2 - 1; k >= 0; --k) siftDown(v, k, n);",
  "}",
  "",
  "void HeapSort::siftDown(std::vector<int>& v, int k, int n){",
  "  int left  = 2 * k + 1;",
  "  int right = 2 * k + 2;",
  "  if (left >= n) return;",
  "  int larger = left;",
  "  if (right < n){",
  "    ++comparisons_;",
  "    if (v[right] > v[left]) larger = right;",
  "  }",
  "  ++comparisons_;",
  "  if (v[k] >= v[larger]) return;",
  "  swap(v, k, larger);",
  "  siftDown(v, larger, n);",
  "}",
  "",
  "void HeapSort::swap(std::vector<int>& v, int a, int b){",
  "  int tmp = v[a];",
  "  v[a] = v[b];",
  "  v[b] = tmp;",
  "  ++swaps_;",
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

// Four functions do not fit the card at once, so keep the lit line inside the
// visible band. A highlight the viewer has to go looking for is no highlight.
function scrollCodeTo(n){
  var pre = document.getElementById("code");
  var el = document.getElementById("ln" + n);
  if (!pre || !el || !pre.getBoundingClientRect || !el.getBoundingClientRect) return;
  var pb = pre.getBoundingClientRect();
  var eb = el.getBoundingClientRect();
  if (!pb.height) return;
  if (eb.top < pb.top + 10) pre.scrollTop -= (pb.top + 10 - eb.top);
  else if (eb.bottom > pb.bottom - 10) pre.scrollTop += (eb.bottom - (pb.bottom - 10));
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
  if (lines && lines.length) scrollCodeTo(lines[0]);
}

// ---------------------------------------------------------------------------
// The structure panel: two views of one array
// ---------------------------------------------------------------------------

var ROW = 38;          // vertical gap between heap levels, set per array size
var NODE_H = 18;       // node height, used to anchor the edges
var VB_W = 1000;       // the SVG's fixed coordinate width

var values = [];       // the array, exactly as both views are showing it
var total = 0;         // how many numbers we are sorting
var treeEls = [];      // treeEls[k] -> the tree node standing for index k
var cellEls = [];      // cellEls[k] -> the array cell standing for index k
var marks = [];        // marks[k] -> the role index k is playing right now
var heapSize = 0;      // v[0..heapSize) is still a heap; the rest is locked
var sinkPath = [];     // indices the value in the current sift-down has visited

// Bookkeeping for the linkage check below. Exported rather than merely logged
// so a test can assert on it.
var linkChecks = 0;
var linkFaults = 0;
function linkageReport(){ return { checks: linkChecks, faults: linkFaults }; }

// Where node k sits, worked out from the index alone: depth 0 holds index 0,
// depth 1 holds 1..2, depth 2 holds 3..6, and so on. Integer arithmetic on
// purpose -- Math.log2 of an exact power of two is the kind of thing that
// comes back 2.9999999 and puts a whole level of the tree one row out.
function levelOf(k){
  var depth = 0, first = 0, slots = 1;
  while (k >= first + slots){ first += slots; slots *= 2; depth++; }
  return { depth: depth, first: first, slots: slots };
}

// A node is centred in its own slot of its own level, so the last level being
// only partly filled costs nothing: the nodes that exist sit exactly where
// they would sit in a full tree, under the parents they belong to.
function centreOf(k){
  var L = levelOf(k);
  return ((k - L.first) + 0.5) / L.slots;
}

function levels(n){ return n > 0 ? levelOf(n - 1).depth + 1 : 1; }

function makeNode(k, value){
  var el = document.createElement("div");
  el.className = "tnode";
  el.style.left = (centreOf(k) * 100) + "%";
  el.style.top  = (levelOf(k).depth * ROW) + "px";

  var val = document.createElement("span");
  val.className = "val";
  val.textContent = value;
  el.appendChild(val);

  var idx = document.createElement("span");
  idx.className = "idx";
  idx.textContent = k;
  el.appendChild(idx);

  document.getElementById("tree").appendChild(el);
  return el;
}

function makeCell(k, value){
  var el = document.createElement("div");
  el.className = "acell";

  var val = document.createElement("span");
  val.className = "val";
  val.textContent = value;
  el.appendChild(val);

  var idx = document.createElement("span");
  idx.className = "idx";
  idx.textContent = k;
  el.appendChild(idx);

  document.getElementById("array").appendChild(el);
  return el;
}

// One SVG sits behind the nodes and holds every edge.
// The SVG uses a fixed 1000-wide coordinate space stretched to fit, so edge
// positions never depend on measuring the element -- which reads 0 before
// layout and changes when the window resizes.
function edgeLayer(){
  var tree = document.getElementById("tree");
  var svg = document.getElementById("edges");
  if (!svg){
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("id", "edges");
    svg.setAttribute("class", "edges");
    svg.setAttribute("preserveAspectRatio", "none");
    tree.insertBefore(svg, tree.firstChild);
  }
  svg.setAttribute("viewBox", "0 0 " + VB_W + " " + (levels(total) * ROW + NODE_H));
  return svg;
}

// Draw parent -> child as two short segments meeting at a shoulder, which is
// what makes it read as a tree rather than a pile of boxes. The edge is named
// for its child, because every node but the root has exactly one edge above it.
function drawEdge(k){
  var svg = edgeLayer();
  var parent = Math.floor((k - 1) / 2);
  var px = centreOf(parent) * VB_W;
  var py = levelOf(parent).depth * ROW + NODE_H;
  var shoulder = py + (ROW - NODE_H) / 2;
  var cx = centreOf(k) * VB_W;
  var cy = levelOf(k).depth * ROW;

  var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M" + px + "," + py + " V" + shoulder + " H" + cx + " V" + cy);
  path.setAttribute("class", "edge");
  path.setAttribute("id", "e" + k);
  svg.appendChild(path);
}

function setEdgeClass(k, cls){
  var e = document.getElementById("e" + k);
  if (e) e.setAttribute("class", cls);
}

function markPathEdge(k){ setEdgeClass(k, "edge path"); }

function clearPathEdges(){
  for (var k = 1; k < total; k++){
    setEdgeClass(k, k >= heapSize ? "edge dim" : "edge");
  }
}

// ---------------------------------------------------------------------------
// The linkage -- the point of the whole lab
// ---------------------------------------------------------------------------

function clearMarks(){
  for (var k = 0; k < total; k++) marks[k] = "";
}

function setMark(k, role){
  if (k >= 0 && k < total) marks[k] = role;
}

// Both views are painted from the one marks array in the one loop, so there is
// no such thing as marking the array and forgetting the tree. Everything the
// animation highlights goes through here.
function paintMarks(){
  for (var k = 0; k < total; k++){
    var cls = marks[k] ? " " + marks[k] : "";
    if (k >= heapSize) cls += " locked";
    if (k === heapSize && heapSize > 0 && heapSize < total) cls += " boundary";
    if (treeEls[k]) treeEls[k].className = "tnode" + cls;
    if (cellEls[k]) cellEls[k].className = "acell" + cls;
  }
  checkLinked();
}

function marksOf(el){
  var parts = String(el.className).split(/\s+/);
  parts.shift();                       // drop the view's own class
  return parts.join(" ");
}

// The claim this lab rests on is that the tree and the array are the same
// data. A run where index k lit up in one view and not the other would quietly
// teach the opposite, so both views are walked after every repaint and any
// disagreement is counted. It should always be zero; linkageReport() is what a
// test asserts on so that nobody has to sit and watch for it.
function checkLinked(){
  var faults = 0;
  for (var k = 0; k < total; k++){
    var t = treeEls[k] ? marksOf(treeEls[k]) : "(missing)";
    var c = cellEls[k] ? marksOf(cellEls[k]) : "(missing)";
    if (t !== c) faults++;
  }
  linkChecks++;
  if (faults){
    linkFaults += faults;
    setStatus("Internal error: the tree and the array disagree on " +
              faults + " index(es).");
  }
  return faults;
}

// Rebuild every mark from the state of the current sift-down. Recomputing the
// whole picture each step -- rather than adding marks and remembering to take
// them off again -- is what keeps a highlight from being left behind when a
// value stops sinking halfway down its path.
function paintSift(k, left, right, chosen){
  clearMarks();
  for (var p = 0; p < sinkPath.length; p++) setMark(sinkPath[p], "path");
  if (left  >= 0 && left  < heapSize) setMark(left,  "child");
  if (right >= 0 && right < heapSize) setMark(right, "child");
  if (chosen >= 0 && chosen < heapSize) setMark(chosen, "chosen");
  if (k >= 0) setMark(k, "parent");    // last, so the parent outranks the path
  paintMarks();
}

function paintValues(){
  for (var k = 0; k < total; k++){
    if (treeEls[k]) treeEls[k].firstChild.textContent = values[k];
    if (cellEls[k]) cellEls[k].firstChild.textContent = values[k];
  }
}

// Move the heap/sorted boundary. This is the one line that makes an in-place
// sort visible: the heap gives up a slot, the sorted tail gains one, and no
// second array is ever allocated.
function setHeapSize(h){
  heapSize = h;
  document.getElementById("heapLabel").textContent =
    h > 0 ? "heap  v[0 .. " + (h - 1) + "]" : "heap  empty";
  document.getElementById("sortedLabel").textContent =
    h < total ? "sorted, locked  v[" + h + " .. " + (total - 1) + "]"
              : "sorted, locked  nothing yet";
  for (var k = 1; k < total; k++){
    if (k >= heapSize) setEdgeClass(k, "edge dim");
  }
  paintMarks();
}

// Fit both views to the array: deeper heaps get shorter rows, and the labels
// shrink before the nodes are allowed to collide.
function fitViews(n){
  ROW = Math.min(44, Math.max(30, Math.floor(250 / levels(n))));

  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    // At n=64 the bottom level holds 64 slots across the tree's width, so the
    // node has to render in well under 15px; the array column narrows at the
    // same time to leave the tree as much of the panel as possible.
    var nodeFont = n <= 16 ? 11 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
    var nodePad  = n <= 16 ? 5  : n <= 32 ? 3 : 1;
    var cellFont = n <= 16 ? 11 : n <= 32 ? 9 : 8;
    var cellW    = n <= 16 ? 28 : n <= 32 ? 24 : 20;
    var arrCol   = n <= 16 ? 300 : n <= 32 ? 270 : 232;
    root.style.setProperty("--nodeFont", nodeFont + "px");
    root.style.setProperty("--nodePadX", nodePad + "px");
    root.style.setProperty("--cellFont", cellFont + "px");
    root.style.setProperty("--cellW", cellW + "px");
    root.style.setProperty("--arrCol", arrCol + "px");
  }

  var tree = document.getElementById("tree");
  tree.className = n > 32 ? "tree compact" : "tree";
  tree.style.height = (levels(n) * ROW + NODE_H) + "px";
}

function clearStage(vals){
  // Not a copy. The views read the very array the algorithm is sorting, which
  // is the only way an in-place sort can be drawn honestly: there is no second
  // array here any more than there is one in the C++.
  values = vals;
  total = values.length;
  treeEls = [];
  cellEls = [];
  marks = [];
  sinkPath = [];
  heapSize = total;
  document.getElementById("tree").innerHTML = "";
  document.getElementById("array").innerHTML = "";
  fitViews(total);
  if (total === 0){
    setHeapSize(0);
    return;
  }
  edgeLayer();
  for (var k = 0; k < total; k++){
    if (k > 0) drawEdge(k);            // every node but the root has one edge above it
    treeEls[k] = makeNode(k, values[k]);
    cellEls[k] = makeCell(k, values[k]);
    marks[k] = "";
  }
  setHeapSize(total);
}

// ---------------------------------------------------------------------------
// Moving a value: one swap, drawn in both views at once
// ---------------------------------------------------------------------------

function flyValue(fromEl, toEl, value){
  var stage = document.getElementById("stage");
  if (!fromEl || !toEl || !stage) return;
  if (!stage.getBoundingClientRect || reducedMotion()) return;
  var sb = stage.getBoundingClientRect();
  var ab = fromEl.getBoundingClientRect();
  var bb = toEl.getBoundingClientRect();
  if (!sb.width) return;               // laid out yet? if not, the repaint is enough

  // travel time tracks the slider, so the value never lags the algorithm
  var travel = Math.max(40, 280 / speedFactor);

  var m = document.createElement("div");
  m.className = "mover";
  m.textContent = value;
  m.style.transitionDuration = (travel / 1000) + "s";
  m.style.left = (ab.left - sb.left) + "px";
  m.style.top  = (ab.top  - sb.top)  + "px";
  stage.appendChild(m);

  requestAnimationFrame(function(){
    m.style.left = (bb.left - sb.left) + "px";
    m.style.top  = (bb.top  - sb.top)  + "px";
  });
  setTimeout(function(){ if (m.parentNode) m.parentNode.removeChild(m); }, travel);
}

// A swap is one event in one array, so it is drawn four times: both values,
// both views. Anything less and the tree and the array would be telling
// different stories about the same exchange.
function moveValue(a, b){
  flyValue(cellEls[a], cellEls[b], values[a]);
  flyValue(cellEls[b], cellEls[a], values[b]);
  flyValue(treeEls[a], treeEls[b], values[a]);
  flyValue(treeEls[b], treeEls[a], values[b]);
}

// swap(v, a, b) from the C++, animated. Lights the helper's own lines, since
// the listing shows it and the swap counter lives inside it.
async function doSwap(v, a, b){
  highlight([36, 37, 38]);
  setMark(a, "moving");
  setMark(b, "moving");
  paintMarks();
  moveValue(a, b);
  await pause(1/2);

  var tmp = v[a]; v[a] = v[b]; v[b] = tmp;
  paintValues();                       // `values` IS v -- see clearStage()
  swaps++;
  highlight([39]);
  setCounts();
  await pause(1/3);
}

// ---------------------------------------------------------------------------
// Heap sort
// ---------------------------------------------------------------------------

async function siftDown(v, k, n, depth){
  pushFrame(k, n, depth);
  sinkPath.push(k);
  drawLane("lanePath", sinkPath, sinkPath.length - 1);
  setPointers(k, n);

  var left  = 2 * k + 1;
  var right = 2 * k + 2;
  highlight([21, 22]);
  paintSift(k, left, right, -1);
  setTriple(v, k, left, right, n, -1);
  setVerdict("?", false);
  // Worded as arithmetic rather than as a claim that the children exist: at
  // this point the code has not checked, and half the nodes in a heap are
  // leaves whose child slots are past the end.
  setNote("Sifting v[" + k + "] = " + v[k] + " down. Its child slots are 2k+1 = " +
          left + " and 2k+2 = " + right + ".");
  await pause(1/2);

  highlight([23]);
  await pause(1/3);
  if (left >= n){
    // A leaf is a legal heap all by itself: there is nothing below it to be
    // out of order with.
    setNote("v[" + k + "] has no children inside the heap \u2014 a leaf is " +
            "already a heap, so this call returns.");
    setVerdict("\u2014", false);
    await pause(1/2);
    popFrame();
    return;
  }

  highlight([24]);
  var larger = left;
  setTriple(v, k, left, right, n, larger);
  paintSift(k, left, right, larger);
  await pause(1/3);

  if (right < n){
    highlight([25, 26, 27]);
    comparisons++;
    setCounts();
    var pickRight = v[right] > v[left];
    showPopup(v[right], ">", v[left],
              pickRight ? "yes \u2192 the right child is the larger one"
                        : "no \u2192 the left child is the larger one");
    addHistory(comparisons, phase,
               "v[" + right + "] > v[" + left + "]   " + v[right] + " > " + v[left],
               pickRight ? "larger: v[" + right + "]" : "larger: v[" + left + "]");
    setNote("Which child is bigger? " + v[left] + " at v[" + left + "] versus " +
            v[right] + " at v[" + right + "].");
    await pause(1);

    if (pickRight){
      larger = right;
      highlight([27]);                 // the assignment on that line ran
    }
    setTriple(v, k, left, right, n, larger);
    paintSift(k, left, right, larger);
    hidePopup();
    await pause(1/2);
  } else {
    setNote("v[" + k + "] has only a left child, so there is nothing to " +
            "choose between \u2014 no comparison is spent here.");
    await pause(1/3);
  }

  highlight([29, 30]);
  comparisons++;
  setCounts();
  var stop = v[k] >= v[larger];
  showPopup(v[k], "\u2265", v[larger],
            stop ? "yes \u2192 v[" + k + "] is already above its children"
                 : "no \u2192 sink it into v[" + larger + "]");
  addHistory(comparisons, phase,
             "v[" + k + "] \u2265 v[" + larger + "]   " + v[k] + " \u2265 " + v[larger],
             stop ? "stop" : "sink");
  setNote("Parent " + v[k] + " against the larger child " + v[larger] + ".");
  await pause(1);

  if (stop){
    highlight([30]);                   // the return that actually ran
    setVerdict("\u2265", false);
    setNote("v[" + k + "] = " + v[k] + " is at least as big as both children. " +
            "The heap property holds here, and everything below it is already " +
            "a heap, so the sink stops.");
    hidePopup();
    await pause(1);
    popFrame();
    return;
  }

  setVerdict("\u2193", true);
  setNote("v[" + k + "] = " + v[k] + " is smaller than v[" + larger + "] = " +
          v[larger] + ", so they trade places and the value carries on down.");
  markSinking();
  markPathEdge(larger);
  hidePopup();

  highlight([31]);
  await pause(1/3);
  await doSwap(v, k, larger);
  paintSift(k, left, right, larger);

  highlight([32]);
  await pause(1/3);
  await siftDown(v, larger, n, depth + 1);
  popFrame();
}

// Start a fresh sink: the path belongs to one top-level sift-down, not to the
// whole sort, so it is cleared here rather than inside siftDown() which calls
// itself.
function startSift(){
  sinkPath = [];
  clearPathEdges();
  clearMarks();
  paintMarks();
  drawLane("lanePath", sinkPath, -1);
}

async function buildHeap(v, n){
  for (var k = Math.floor(n / 2) - 1; k >= 0; k--){
    highlight([17]);
    setPhase("build", "Phase 1 \u2014 build heap",
             "sifting v[" + k + "], working up to v[0]");
    setStatus("Build heap: sift v[" + k + "] down. Everything from v[" +
              Math.floor(n / 2) + "] on is a leaf and is already a heap.");
    startSift();
    await pause(1/2);
    await siftDown(v, k, n, 0);
  }
}

async function heapSort(v){
  comparisons = 0; swaps = 0;
  buildComparisons = 0; buildSwaps = 0;
  extractComparisons = 0; extractSwaps = 0;

  var n = v.length;
  setPhase("build", "Phase 1 \u2014 build heap", "starting at the last parent");
  setCounts();
  highlight([2, 3, 4]);
  setHeapSize(n);                      // during the build the whole array is the heap
  setPointers(null, n);
  await pause(1/2);

  highlight([5]);
  await pause(1/3);
  await buildHeap(v, n);

  highlight([6, 7]);
  setCounts();                         // freezes the build phase's totals
  var built = buildComparisons;
  clearMarks(); paintMarks();
  setNote("Heap built.");
  setStatus("Heap built in " + built + " comparisons and " + buildSwaps +
            " swaps. Every parent is now at least as big as both of its " +
            "children, so v[0] is the largest value in the array.");
  await pause(1);

  setPhase("extract", "Phase 2 \u2014 extract max", "heap size " + n);
  for (var end = n - 1; end > 0; end--){
    highlight([8]);
    setPhase("extract", "Phase 2 \u2014 extract max",
             "heap size " + (end + 1) + ", sorted tail " + (n - end - 1));
    setPointers(null, end + 1);
    await pause(1/3);

    highlight([9]);
    clearMarks();
    setMark(0, "parent");
    setMark(end, "chosen");
    paintMarks();
    setStatus("v[0] = " + v[0] + " is the largest value left in the heap, so " +
              "it swaps with v[" + end + "] and locks there for good.");
    setNote("Root v[0] = " + v[0] + " trades places with v[" + end + "] = " +
            v[end] + ", and leaves the heap.");
    await pause(1/2);
    await doSwap(v, 0, end);

    // The heap gives up its last slot and the sorted tail gains one. No second
    // array is ever allocated -- this boundary moving left is the whole of
    // "heap sort sorts in place".
    setHeapSize(end);
    startSift();
    await pause(1/3);

    highlight([10]);
    await pause(1/3);
    await siftDown(v, 0, end, 0);
  }

  // The one value still in the heap has nothing left to be out of order with,
  // so the heap region closes and the whole array reads as sorted.
  setHeapSize(0);
  highlight([12, 13]);
  setCounts();
  clearMarks(); paintMarks();
  clearPathEdges();
  setVerdict("\u2014", false);
  setNote("Done.");
  await pause(1/2);
  highlight([]);
  hidePopup();
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

document.getElementById("sortBtn").addEventListener("click", async function(){
  if (running) return;                 // ignore a second click mid-sort
  var vals = readNumbers();
  if (vals.length < 2){ setStatus("Give me at least two numbers."); return; }
  if (vals.length > 64){ setStatus("Keep it to 64 numbers -- past that the tree is unreadable."); return; }

  running = true;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = false;
  document.getElementById("sortBtn").disabled = true;
  phase = "";
  comparisons = 0; swaps = 0;
  buildComparisons = 0; buildSwaps = 0;
  extractComparisons = 0; extractSwaps = 0;
  setCounts();
  clearHistory(); hidePopup(); clearWorkspace(); clearStack();
  clearStage(vals);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await heapSort(vals);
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
  setPhase("", "Done", "");
  clearStack();
  setStatus("Done: " + vals.join(", ") + "  (" + comparisons + " comparisons, " +
            swaps + " swaps \u2014 build " + buildComparisons + "/" + buildSwaps +
            ", extract " + extractComparisons + "/" + extractSwaps + ")");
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
  phase = "";
  comparisons = 0; swaps = 0;
  buildComparisons = 0; buildSwaps = 0;
  extractComparisons = 0; extractSwaps = 0;
  setCounts();
  highlight([]); hidePopup();
  clearHistory(); clearWorkspace(); clearStack();
  setPhase("", "Not running", "");
  clearStage(readNumbers());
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
setPhase("", "Not running", "");
clearStage(readNumbers());
