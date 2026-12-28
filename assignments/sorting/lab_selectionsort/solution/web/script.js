// Selection Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws the array as bars. The sorted prefix locks in from the left; the
// unsorted remainder is one region being scanned for its smallest value.
// The whole lab lives in one moment: most of the scan finds nothing, so the
// rare instant minIdx actually changes has to look different from the many
// instants it does not.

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

// Append one line to the running history, and mark it as the newest.
function addHistory(n, jVal, minVal, changed, j, minIdx){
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
    jVal + " < " + minVal + "   j=" + j));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = changed ? "new min → " + jVal + " (idx " + minIdx + ")"
                             : "minIdx stays";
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
// The C++ listing, and highlighting whichever line is running
// ---------------------------------------------------------------------------

// Exactly the code from Part A. Line numbers here are the array indices + 1,
// which is what highlight() takes.
var CPP = [
  "void SelectionSort::sort(std::vector<int>& v){",
  "  comparisons_ = 0;",
  "  swaps_ = 0;",
  "  int n = (int)v.size();",
  "  for (int i = 0; i < n - 1; ++i){",
  "    int minIdx = findMin(v, i);",
  "    if (minIdx != i){",
  "      std::swap(v[i], v[minIdx]);",
  "      ++swaps_;",
  "    }",
  "  }",
  "}",
  "",
  "int SelectionSort::findMin(std::vector<int>& v, int start){",
  "  int minIdx = start;",
  "  for (int j = start + 1; j < (int)v.size(); ++j){",
  "    ++comparisons_;",
  "    if (v[j] < v[minIdx])",
  "      minIdx = j;",
  "  }",
  "  return minIdx;",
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
// Selection sort
// ---------------------------------------------------------------------------

// Scan v[start .. end) for its smallest value. Every value after the first
// costs one comparison, no matter what the array looks like -- that fixed
// cost is the whole point of the lab, and findMin is where it is paid.
async function findMin(v, start){
  highlight([14]);                      // entering findMin()
  await pause(1/2);

  var minIdx = start;
  highlight([15]);                      // assume the first value is smallest
  renderBars(v, start, start, minIdx, false);
  renderMinCell(v[minIdx], false);
  setPointers(start, minIdx);
  setLoopState(start, start, minIdx, "j");
  await pause(1/2);

  for (var j = start + 1; j < v.length; j++){
    highlight([16]);                    // loop condition: the scan sweeps on
    drawLane("laneScan", v, "arr", j, start);
    renderBars(v, start, j, minIdx, false);
    renderMinCell(v[minIdx], false);     // steady state while a new value is decided
    setPointers(j, minIdx);
    setLoopState(start, j, minIdx, "j");
    await pause(1/2);

    // lines 17-18: the comparison is being decided
    highlight([17, 18]);
    var jVal = v[j], curMinVal = v[minIdx];
    var isSmaller = jVal < curMinVal;
    showPopup(jVal, curMinVal, isSmaller);
    await pause(1);

    comparisons++;
    setCompareCount(comparisons);
    // isSmaller means minIdx is about to become j -- log the index it is
    // moving to, not the one it is leaving.
    addHistory(comparisons, jVal, curMinVal, isSmaller, j, isSmaller ? j : minIdx);

    // line 18 alone if nothing changed, 18+19 if minIdx just moved --
    // whichever branch actually ran
    highlight(isSmaller ? [18, 19] : [18]);
    if (isSmaller) minIdx = j;
    renderBars(v, start, j, minIdx, isSmaller);
    renderMinCell(v[minIdx], isSmaller);
    setPointers(j, minIdx);
    setLoopState(start, j, minIdx, "j");
    hidePopup();
    // linger a little longer on a real change -- it is the rare event
    await pause(isSmaller ? 3/4 : 1/3);
  }

  highlight([21]);                      // findMin() returns
  await pause(1/3);
  return minIdx;
}

async function selectionSort(v){
  comparisons = 0; swaps = 0;
  setCompareCount(0); setSwapCount(0);
  highlight([2, 3]);                    // reset the counters
  await pause(1/2);

  var n = v.length;
  highlight([4]);                       // int n = v.size()
  await pause(1/3);

  for (var i = 0; i < n - 1; i++){
    highlight([5]);                     // loop condition: a new pass begins
    setLoopState(i, -1, -1, "i");
    renderBars(v, i, -1, -1, false);
    drawLane("laneScan", v, "arr", -1, i);
    renderMinCell(null, false);
    setPointers(-1, -1);
    await pause(1/3);

    highlight([6]);                     // call findMin
    setLoopState(i, i, i, "j");
    await pause(1/3);

    var minIdx = await findMin(v, i);

    highlight([7]);                     // if (minIdx != i)
    setLoopState(i, n - 1, minIdx, "minIdx");
    await pause(1/2);

    if (minIdx !== i){
      highlight([8, 9]);                // the swap actually happens
      moveValue("barsRow", i, minIdx, v[i]);
      moveValue("barsRow", minIdx, i, v[minIdx]);
      var tmp = v[i]; v[i] = v[minIdx]; v[minIdx] = tmp;
      swaps++;
      setSwapCount(swaps);
      await pause(1);
    }
    // whether or not a swap happened, v[i] is now final -- lock it in
    renderBars(v, i + 1, -1, -1, false);
    await pause(1/3);
  }

  highlight([12]);                      // sort() returns
  await pause(1/3);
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
  clearHistory(); hidePopup(); clearWorkspace(); clearLoopState();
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
  highlight([]); hidePopup();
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
  highlight([]); hidePopup();
  clearHistory(); clearWorkspace(); clearLoopState();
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
clearLoopState();
draw(readNumbers());
