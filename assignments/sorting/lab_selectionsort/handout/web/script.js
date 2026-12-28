// Selection Sort Visualiser
// Author: <your name here>
//
// Part B of the lab. You are writing selection sort again, in JavaScript,
// and showing what it does on screen.
//
// The C++ in Part A runs to completion and prints an answer. That will not
// work here: if you sort the array in a normal loop, the browser paints once
// at the end and the user sees nothing move. So your sort has to pause
// between steps. The sleep()/pause() helpers below are how you do that.
//
// Everything in this file above "Selection sort" is provided: the bars, the
// workspace, the loop-state panel, and the speed/pause/reset machinery.
// Read it, then fill in the two algorithm functions at the bottom of the
// file.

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
function setCompareCount(n){ document.getElementById("compareCount").textContent = n; }
function setSwapCount(n){ document.getElementById("swapCount").textContent = n; }

// Pop the current comparison up over the bars.
function showPopup(jVal, minVal, isSmaller){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  var main = document.createTextNode(jVal + "  <  " + minVal + " ?");
  el.appendChild(main);
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = isSmaller ? "yes → new minimum"
                            : "no → minIdx unchanged";
  el.appendChild(v);
  el.className = "popup show";
}

function hidePopup(){
  document.getElementById("popup").className = "popup";
}

// Bar transitions are set in CSS at a fixed duration; at high speed they
// would trail the algorithm, so scale them with the slider too.
function applyMotionSpeed(){
  var t = Math.max(60, 330 / speedFactor) / 1000;
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--moveTime", t + "s");
  }
}

// ---------------------------------------------------------------------------
// The workspace: the unsorted region being scanned, and the minimum tracker
// ---------------------------------------------------------------------------

// Draw one lane. `cells` are the values, `head` is the index the code is
// currently looking at, `used` is how many have already been locked in.
// -1 means "no such index this instant".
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

// The minimum tracker gets its own cell rather than a lane, because it is
// not a position in the array -- it is a value the loop is holding onto.
// `changed` is what makes the rare "found something smaller" instant look
// different from the many instants that leave it alone.
function renderMinCell(value, changed){
  var lane = document.getElementById("laneMin");
  lane.innerHTML = "";
  var c = document.createElement("div");
  c.className = "wcell min" + (changed ? " changed" : "");
  c.textContent = (value === null || value === undefined) ? "." : value;
  lane.appendChild(c);
}

function setPointers(j, minIdx){
  document.getElementById("ptrJ").textContent   = "j = "      + (j      === -1 ? "-" : j);
  document.getElementById("ptrMin").textContent = "minIdx = " + (minIdx === -1 ? "-" : minIdx);
}

function clearWorkspace(){
  document.getElementById("laneScan").innerHTML = "";
  renderMinCell(null, false);
  setPointers(-1, -1);
}

// Send a value flying from its old slot to its new one -- called twice for a
// swap, once per direction, so the two movers visibly cross paths.
function moveValue(laneId, fromIndex, toIndex, value){
  var stage = document.getElementById("stage");
  var lane = document.getElementById(laneId);
  var src = lane.children[fromIndex];
  var dst = lane.children[toIndex];
  if (!src || !dst || !stage) return;
  var wb = stage.getBoundingClientRect();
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
  stage.appendChild(m);

  requestAnimationFrame(function(){
    m.style.left = (db.left - wb.left) + "px";
    m.style.top  = (db.top  - wb.top)  + "px";
  });
  setTimeout(function(){ if (m.parentNode) m.parentNode.removeChild(m); }, travel);
}

// ---------------------------------------------------------------------------
// The loop-state panel: which loop variables are alive right now
// ---------------------------------------------------------------------------

var loopState = null;   // {i, j, minIdx, active} or null when nothing is running

function renderLoopState(){
  var el = document.getElementById("stack");
  el.innerHTML = "";
  if (!loopState){
    var e = document.createElement("div");
    e.className = "empty";
    e.textContent = "not running";
    el.appendChild(e);
    return;
  }
  var rows = [
    { name: "i",      val: loopState.i,      note: "boundary",         key: "i" },
    { name: "j",      val: loopState.j,      note: "scan",             key: "j" },
    { name: "minIdx", val: loopState.minIdx, note: "current minimum",  key: "minIdx" }
  ];
  for (var r = 0; r < rows.length; r++){
    var row = rows[r];
    var isTop = (loopState.active === row.key);
    var div = document.createElement("div");
    div.className = "frame" + (isTop ? " top" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = isTop ? "▶" : "";
    div.appendChild(arrow);

    div.appendChild(document.createTextNode(
      row.name + " = " + (row.val === -1 ? "-" : row.val)));

    var lvl = document.createElement("span");
    lvl.className = "lvl";
    lvl.textContent = " " + row.note;
    div.appendChild(lvl);

    el.appendChild(div);
  }
}

function setLoopState(i, j, minIdx, active){
  loopState = { i: i, j: j, minIdx: minIdx, active: active };
  renderLoopState();
}
function clearLoopState(){ loopState = null; renderLoopState(); }

var comparisons = 0;
var swaps = 0;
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
// The structure panel: the array as bars
// ---------------------------------------------------------------------------

var bars = [];          // index -> { wrap, v, fill }
var barLo = 0, barHi = 0; // the value range the bar heights are scaled against
var total = 0;           // how many numbers we are sorting
var BAR_MAX_H = 140;     // tallest a bar gets, in pixels

// Fit the bars to the array: past a point they get thinner and their labels
// get smaller, the same way the tree panel in merge sort shrinks its nodes.
function fitBars(n){
  var font = n <= 16 ? 11 : n <= 32 ? 9 : n <= 48 ? 8 : 7;
  var gap  = n <= 16 ? 4  : n <= 32 ? 3 : n <= 48 ? 2 : 1;
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--barFont", font + "px");
    root.style.setProperty("--barGap", gap + "px");
  }
}

// Map a value to a bar height. Scaled to the range actually in play, so one
// small outlier does not flatten every other bar in the array.
function heightFor(value, lo, hi){
  if (hi === lo) return BAR_MAX_H * 0.6;
  var t = (value - lo) / (hi - lo);
  return 24 + t * (BAR_MAX_H - 24);
}

function clearStage(values){
  var row = document.getElementById("barsRow");
  row.innerHTML = "";
  bars = [];
  total = values.length;
  fitBars(total);

  var lo = values.length ? Math.min.apply(null, values) : 0;
  var hi = values.length ? Math.max.apply(null, values) : 0;
  barLo = lo; barHi = hi;

  for (var k = 0; k < values.length; k++){
    var wrap = document.createElement("div");
    wrap.className = "bar unsorted";

    var vEl = document.createElement("div");
    vEl.className = "v";
    vEl.textContent = values[k];

    var fill = document.createElement("div");
    fill.className = "fill";
    fill.style.height = heightFor(values[k], lo, hi) + "px";

    wrap.appendChild(vEl);
    wrap.appendChild(fill);
    row.appendChild(wrap);
    bars.push({ wrap: wrap, v: vEl, fill: fill });
  }
  document.getElementById("boundary").style.left = "0%";
}

// The starter's draw(), kept so the page has something before Sort is pressed.
function draw(values){
  clearStage(values);
}

// Redraw every bar from the live array and mark which region is which:
// sorted prefix (locked in, left of i), the scan position j, and the current
// minimum minIdx -- filled solid the instant it changes, dashed while it is
// merely being held.
function renderBars(v, i, j, minIdx, changed){
  var n = v.length;
  for (var k = 0; k < n; k++){
    var b = bars[k];
    if (!b) continue;
    b.v.textContent = v[k];
    b.fill.style.height = heightFor(v[k], barLo, barHi) + "px";

    var cls = "bar " + (k < i ? "sorted" : "unsorted");
    if (k === j) cls += " scan";
    if (k === minIdx) cls += (changed ? " newmin" : " min");
    b.wrap.className = cls;
  }
  document.getElementById("boundary").style.left = (n ? (i / n * 100) : 0) + "%";
}

// ---------------------------------------------------------------------------
// Selection sort -- yours to write
// ---------------------------------------------------------------------------

// TODO 1. Scan v[start .. v.length - 1] for its smallest value -- the same
//   algorithm as findMin() in your C++, animated:
//   1. minIdx = start. Call renderBars(v, start, start, minIdx, false),
//      renderMinCell(v[minIdx], false), setPointers(start, minIdx) and
//      setLoopState(start, start, minIdx, "j") so the page shows where you
//      are starting from.
//   2. For j from start + 1 to the end of v:
//        - redraw for the new scan position: drawLane("laneScan", v, "arr",
//          j, start), renderBars(v, start, j, minIdx, false), setPointers,
//          setLoopState -- same shape as step 1, with the new j.
//        - decide the comparison: is v[j] less than v[minIdx]? Show it with
//          showPopup(v[j], v[minIdx], <the answer>), then add 1 to
//          comparisons and call setCompareCount(comparisons).
//        - if v[j] is smaller, set minIdx = j. Either way, call
//          renderBars/renderMinCell/setPointers/setLoopState again with the
//          new minIdx and pass whether it changed -- that flag is what makes
//          the rare "new minimum" instant look different from the many
//          instants that leave minIdx alone. Call hidePopup() once you have.
//        - await pause(...) between steps, the same way your C++ loops
//          without pausing at all; the pausing is what makes this a
//          visualiser instead of just another sort.
//   3. Return minIdx.
async function findMin(v, start){

}

// TODO 2. Sort the whole array -- the same algorithm as sort() in your C++,
//   animated:
//   1. Reset comparisons and swaps to 0 and show them with
//      setCompareCount(0) / setSwapCount(0).
//   2. For i from 0 up to (not including) v.length - 1:
//        - update the loop state and bars for the new pass (setLoopState,
//          renderBars, drawLane, renderMinCell, setPointers -- see how the
//          workspace functions are used elsewhere in this file for the
//          shapes they expect).
//        - minIdx = await findMin(v, i).
//        - if minIdx is not i: animate the swap with moveValue() -- call it
//          twice, once for each direction, so the two values visibly cross
//          -- then actually swap v[i] and v[minIdx], add 1 to swaps, and
//          call setSwapCount(swaps). If minIdx IS already i, do nothing:
//          most passes end this way.
//        - either way, redraw the bars once i's value is final.
//        - await pause(...) between steps.
async function selectionSort(v){

}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

document.getElementById("sortBtn").addEventListener("click", async function(){
  if (running) return;                 // ignore a second click mid-sort
  var values = readNumbers();
  if (values.length < 2){ setStatus("Give me at least two numbers."); return; }
  if (values.length > 64){ setStatus("Keep it to 64 numbers -- past that the bars are unreadable."); return; }

  running = true;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = false;
  document.getElementById("sortBtn").disabled = true;
  comparisons = 0; swaps = 0; setCompareCount(0); setSwapCount(0);
  hidePopup(); clearWorkspace(); clearLoopState();
  clearStage(values);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await selectionSort(values);
  } catch (e) {
    // Reset was pressed mid-sort. Everything on screen has already been
    // cleared by the Reset handler, so just stop.
    if (e instanceof Cancelled) cancelled = true;
    else throw e;
  }

  if (cancelled) return;
  hidePopup();
  clearLoopState();
  running = false;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = true;
  document.getElementById("sortBtn").disabled = false;
  setStatus("Done: " + values.join(", ") + "  (" + comparisons + " comparisons, " + swaps + " swaps)");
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
  comparisons = 0; swaps = 0; setCompareCount(0); setSwapCount(0);
  hidePopup();
  clearWorkspace(); clearLoopState();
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
clearLoopState();
draw(readNumbers());
