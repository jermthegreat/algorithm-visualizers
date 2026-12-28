// Insertion Sort Visualiser
// Author: <your name here>
//
// Part B of the lab. You are writing insertion sort again, in JavaScript,
// and showing what it does on screen.
//
// The C++ in Part A runs to completion and prints an answer. That will not
// work here: if you sort the array in a normal loop, the browser paints once
// at the end and the user sees nothing move. So your sort has to pause
// between steps. The sleep()/pause() helpers below are how you do that --
// they, the buttons, and the drawing primitives that follow are all
// provided. Read them, then work through the two TODOs in order.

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
  document.getElementById("count").textContent = comparisons;
  document.getElementById("shiftCount").textContent = shifts;
}

// Pop the current comparison up over the bars.
function showPopup(atJ, key, isGreater){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  var main = document.createTextNode(atJ + "  >  " + key + " ?");
  el.appendChild(main);
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = isGreater ? "yes → shift v[j] right"
                            : "no → key belongs here";
  el.appendChild(v);
  el.className = "popup show";
}

function hidePopup(){
  document.getElementById("popup").className = "popup";
}

// Bar and chip transitions are set in CSS at a fixed duration; at high speed
// they would trail the algorithm, so scale them with the slider too.
function applyMotionSpeed(){
  var t = Math.max(60, 330 / speedFactor) / 1000;
  var root = document.documentElement;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--moveTime", t + "s");
  }
}

// ---------------------------------------------------------------------------
// The workspace: the key in its own cell, and the array v being shifted
// ---------------------------------------------------------------------------

// Draw one lane. `cells` are the values, `head` is the index the code is
// currently looking at, `used` is how many have been consumed already.
// A null/undefined value draws as an empty cell -- this is how the array
// lane shows the gap the key left behind.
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

// Draw the array lane, showing the gap (if any) as an empty cell and the
// position under comparison (if any) as the head.
function drawLaneArray(v, gapIndex, headIndex){
  var laneValues = v.slice();
  if (gapIndex >= 0) laneValues[gapIndex] = null;
  drawLane("laneV", laneValues, "dst", headIndex, undefined);
}

function setPointers(i, j){
  document.getElementById("ptrI").textContent = "i = " + (i === null ? "-" : i);
  document.getElementById("ptrJ").textContent = "j = " + (j === null ? "-" : j);
}

function clearWorkspace(){
  ["laneKey", "laneV"].forEach(function(id){
    document.getElementById(id).innerHTML = "";
  });
  setPointers(null, null);
}

// Send a value from its cell in one lane across to its slot in another.
// (Insertion sort moves the same value both ways -- out to the key lane,
// and back into the array -- so the destination lane is a parameter here
// instead of being fixed.)
function moveValue(fromLaneId, fromIndex, toLaneId, toIndex, value){
  var work = document.querySelector(".work");
  var src = document.getElementById(fromLaneId).children[fromIndex];
  var dst = document.getElementById(toLaneId).children[toIndex];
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
// Loop state: i, j and key. Not a call stack -- insertion sort never
// recurses -- but drawn with the same .stack/.frame panel so the five labs
// read as one family.
// ---------------------------------------------------------------------------

var loopState = { i: null, j: null, key: null };

function renderStack(){
  var el = document.getElementById("stack");
  el.innerHTML = "";
  if (loopState.i === null){
    var e = document.createElement("div");
    e.className = "empty";
    e.textContent = "empty";
    el.appendChild(e);
    return;
  }

  var rows = [];
  rows.push({ text: "i = " + loopState.i, tag: "outer for", active: loopState.j === null });
  if (loopState.j !== null){
    rows.push({ text: "j = " + loopState.j, tag: "inner while", active: true });
  }
  if (loopState.key !== null){
    rows.push({ text: "key = " + loopState.key, tag: "held value", active: false });
  }

  for (var r = 0; r < rows.length; r++){
    var row = document.createElement("div");
    row.className = "frame" + (rows[r].active ? " top" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = rows[r].active ? "▶" : "";
    row.appendChild(arrow);

    row.appendChild(document.createTextNode(rows[r].text));

    var lvl = document.createElement("span");
    lvl.className = "lvl";
    lvl.textContent = " " + rows[r].tag;
    row.appendChild(lvl);

    el.appendChild(row);
  }
}

function setLoopState(i, j, key){
  loopState = { i: i, j: j, key: key };
  renderStack();
}
function clearStack(){
  loopState = { i: null, j: null, key: null };
  renderStack();
}

var comparisons = 0;
var shifts = 0;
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
// The structure panel: the array as bars, and the key's floating chip.
// TODO 1 (below) is the only thing that has to create the elements
// renderBars operates on; once it does, the rest of this section just works.
// ---------------------------------------------------------------------------

var BAR_AREA_PX = 150;   // tallest a bar is allowed to draw
var bars = [];           // one persistent element per array index -- { el, val }
var barsN = 0;           // how many numbers we are sorting
var barsMax = 1;         // largest |value| in play, for scaling bar heights
var keyChipEl = null;    // the floating chip that shows the lifted key

function barHeightPx(val){
  return Math.max(6, Math.round((Math.abs(val) / barsMax) * BAR_AREA_PX));
}

// Past this many bars a value label would collide with its neighbours, so
// hide the labels and let the heights alone carry the picture.
function fitBars(n){
  document.getElementById("stage").className = "stage" + (n > 32 ? " dense" : "");
}

// Redraw every bar from the live array and mark which region is which:
// sorted prefix (locked in, left of sortedUpto), the bar currently being
// weighed against the key (compareIndex), and the hole the key left behind
// (gapIndex) -- with the chip that holds the key floating above it.
function renderBars(values, gapIndex, keyValue, sortedUpto, compareIndex){
  for (var idx = 0; idx < barsN; idx++){
    var b = bars[idx];
    if (!b) continue;
    if (idx === gapIndex){
      b.el.className = "bar gap";
      b.el.style.height = "14px";
      b.val.textContent = "";
    } else {
      var cls = "bar";
      if (idx < sortedUpto) cls += " sorted";
      if (idx === compareIndex) cls += " comparing";
      b.el.className = cls;
      b.el.style.height = barHeightPx(values[idx]) + "px";
      b.val.textContent = values[idx];
    }
  }

  if (gapIndex >= 0){
    keyChipEl.className = "keyChip";
    keyChipEl.style.left = (((gapIndex + 0.5) / barsN) * 100) + "%";
    keyChipEl.textContent = keyValue;
  } else {
    keyChipEl.className = "keyChip hidden";
  }
}

// TODO 1. Draw `values` into #stage as height-proportional bars, and fill in
//   bars/barsN/barsMax/keyChipEl so renderBars (and barHeightPx, which it
//   calls) can find them:
//     - clear #stage, set bars = [], barsN = values.length, set barsMax to
//       the largest absolute value in values -- never let it hit 0, floor it
//       at 1, the same guard barHeightPx relies on -- and call fitBars(barsN)
//     - for each value: make a div with class "bar", position it with
//       inline left/width as percentages (itsIndex / barsN and 1 / barsN),
//       give it a child span with class "val" holding the number as text,
//       append it to #stage, and push { el: thatDiv, val: thatSpan } onto
//       bars so it lands at index itsIndex
//     - make the key's floating chip once: a div with class "keyChip
//       hidden", appended to #stage and stored in keyChipEl -- renderBars
//       switches its class and repositions it once a key is lifted, but only
//       once this function has created it
//     - call renderBars(values, -1, null, 0, -1) so the page shows the
//       array, fully unsorted, before Sort is pressed
//   Get this working before anything else -- press Sort and see the bars
//   appear. Everything below is easier once you can see something.
function clearStage(values){

}

// ---------------------------------------------------------------------------
// Your code
// ---------------------------------------------------------------------------

// TODO 2. Sort v in place, pausing between steps so the sort is visible.
//   This is the same algorithm as InsertionSort::sort in Part A -- see that
//   file's comments (and the short-circuit rule in README.md) for exactly
//   when a comparison counts. Reset comparisons and shifts to 0 and call
//   setCounts() before the loop starts.
//   For i from 1 to v.length - 1:
//     - lift key = v[i] out of the array. Show it: drawLane("laneKey",
//       [null], "key", 0) to open an empty key cell, moveValue("laneV", i,
//       "laneKey", 0, key) to fly the value across, then drawLane("laneKey",
//       [key], "key", 0) once it lands. setLoopState(i, null, key) so the
//       loop-state panel shows i and the held key before j exists.
//     - j starts at i - 1. Call setLoopState(i, j, key), then open the hole
//       v[i] left behind in the array lane with drawLaneArray(v, j + 1, -1)
//       and renderBars(v, j + 1, key, i, -1) -- the gap index is always
//       j + 1, the slot key will eventually fall back into.
//     - while j >= 0 and v[j] > key:
//         - redraw for the comparison about to happen: drawLaneArray(v,
//           j + 1, j) to mark v[j] as the head, setPointers(i, j),
//           renderBars(v, j + 1, key, i, j) -- do this before you know the
//           verdict, then decide it: showPopup(v[j], key, v[j] > key) shows
//           which way it went.
//         - this is a comparison: add 1 to comparisons and call setCounts().
//         - shift: moveValue("laneV", j, "laneV", j + 1, v[j]) to animate
//           it, then actually write v[j + 1] = v[j]. Add 1 to shifts and
//           call setCounts().
//         - j = j - 1, call hidePopup(), and redraw (renderBars(v, j + 1,
//           key, i, -1)) before the next await.
//         - await pause(...) after each redraw so the viewer can see it; a
//           bigger fraction (up to 1) means a longer pause.
//     - the while loop above can also stop two other ways -- because j ran
//       off the front (j < 0, no comparison charged: v[j] > key was never
//       evaluated), or because v[j] > key came back false while j was still
//       >= 0 (that comparison DID happen and still counts). Either way,
//       redraw once more with setLoopState(i, j, key), and if j >= 0, add 1
//       to comparisons and call setCounts() for that final check -- do this
//       once, after the loop, not inside it, or you will double-count.
//     - drop key into its slot: moveValue("laneKey", 0, "laneV", j + 1, key)
//       to fly it back, then v[j + 1] = key. Clear the key lane
//       (drawLane("laneKey", [], "key", -1)), redraw the array with no gap
//       (drawLaneArray(v, -1, -1)) and the bars with the sorted prefix now
//       one longer (renderBars(v, -1, null, i + 1, -1)), and setLoopState(i,
//       null, null) before moving to the next i.
//   When the outer loop finishes, call clearStack() and setPointers(null,
//   null) so the panels read as "not running" again.
async function insertionSort(v){

}

// ---------------------------------------------------------------------------
// Wiring -- provided.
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
  comparisons = 0; shifts = 0; setCounts();
  hidePopup(); clearWorkspace(); clearStack();
  clearStage(values);
  drawLaneArray(values, -1, -1);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await insertionSort(values);
  } catch (e) {
    // Reset was pressed mid-sort. Everything on screen has already been
    // cleared by the Reset handler, so just stop.
    if (e instanceof Cancelled) cancelled = true;
    else throw e;
  }

  if (cancelled) return;
  hidePopup();
  running = false;
  setPaused(false);
  document.getElementById("pauseBtn").disabled = true;
  document.getElementById("sortBtn").disabled = false;
  setStatus("Done: " + values.join(", ") +
    "  (" + comparisons + " comparisons, " + shifts + " shifts)");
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
  comparisons = 0; shifts = 0; setCounts();
  hidePopup();
  clearWorkspace(); clearStack();
  var values = readNumbers();
  clearStage(values);
  drawLaneArray(values, -1, -1);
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
clearStage(readNumbers());
drawLaneArray(readNumbers(), -1, -1);
