// Insertion Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws the array as a row of bars, sorted prefix on the left. The key is
// lifted bodily out of the array into a floating chip above its own slot,
// leaving that slot drawn as a dotted hole -- not a highlighted cell, an
// actual gap. The hole travels left one slot per shift; the key drops back
// in when the inner loop stops.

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

// Append one line to the running history, and mark it as the newest.
function addHistory(n, atJ, key, isGreater, i){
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
    atJ + " > " + key + "   (i=" + i + ")"));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = isGreater ? "shift" : "stop";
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
// (Merge sort's version always lands in laneV; insertion sort moves the
// same value both ways -- out to the key lane, and back into the array --
// so the destination lane is a parameter here instead of being fixed.)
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
// The bar chart, and the key's floating chip
// ---------------------------------------------------------------------------

var BAR_AREA_PX = 150;   // tallest a bar is allowed to draw
var bars = [];           // one persistent element per array index
var barsN = 0;
var barsMax = 1;
var keyChipEl = null;

function barHeightPx(val){
  return Math.max(6, Math.round((Math.abs(val) / barsMax) * BAR_AREA_PX));
}

// Past this many bars a value label would collide with its neighbours, so
// hide the labels and let the heights alone carry the picture.
function fitBars(n){
  document.getElementById("stage").className = "stage" + (n > 32 ? " dense" : "");
}

// (Re)build the bar row and the key chip from scratch. Called on Sort and
// on Reset -- everything else just updates these same elements in place, so
// their CSS transitions can animate left/height instead of jumping.
function clearStage(values){
  var stage = document.getElementById("stage");
  stage.innerHTML = "";
  bars = [];
  barsN = values.length;
  barsMax = Math.max.apply(null, values.map(function(n){ return Math.abs(n); }).concat([1]));
  fitBars(barsN);

  for (var idx = 0; idx < barsN; idx++){
    var el = document.createElement("div");
    el.className = "bar";
    el.style.left = ((idx / barsN) * 100) + "%";
    el.style.width = ((100 / barsN)) + "%";
    var val = document.createElement("span");
    val.className = "val";
    el.appendChild(val);
    stage.appendChild(el);
    bars.push({ el: el, val: val });
  }

  var chip = document.createElement("div");
  chip.className = "keyChip hidden";
  stage.appendChild(chip);
  keyChipEl = chip;

  renderBars(values, -1, null, 0, -1);
}

// gapIndex: the slot the key came from (-1 while no key is lifted)
// keyValue: the value floating in the chip, or null
// sortedUpto: bars left of this index are drawn as the sorted region
// compareIndex: the bar currently being weighed against the key, or -1
function renderBars(values, gapIndex, keyValue, sortedUpto, compareIndex){
  for (var idx = 0; idx < barsN; idx++){
    var b = bars[idx];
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

// ---------------------------------------------------------------------------
// The C++ listing, and highlighting whichever line is running
// ---------------------------------------------------------------------------

// Exactly the code from Part A. Line numbers here are the array indices + 1,
// which is what highlight() takes.
var CPP = [
  "void InsertionSort::sort(std::vector<int>& v){",
  "  comparisons_ = 0;",
  "  shifts_ = 0;",
  "  for (size_t i = 1; i < v.size(); ++i){",
  "    int key = v[i];",
  "    int j = (int)i - 1;",
  "    while (j >= 0 && v[j] > key){",
  "      ++comparisons_;",
  "      v[j + 1] = v[j];",
  "      ++shifts_;",
  "      --j;",
  "    }",
  "    if (j >= 0) ++comparisons_;",
  "    v[j + 1] = key;",
  "  }",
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
// Insertion sort
// ---------------------------------------------------------------------------

async function insertionSort(v){
  highlight([1]);                  // entering sort()
  await pause(1/3);

  comparisons = 0; shifts = 0; setCounts();
  highlight([2, 3]);                // reset both counters
  await pause(1/3);

  for (var i = 1; i < v.length; i++){
    highlight([4]);                 // the for loop's own line, each i
    setLoopState(i, null, null);
    renderBars(v, -1, null, i, -1);
    await pause(1/3);

    var key = v[i];
    highlight([5]);                 // lift v[i] out into key
    setLoopState(i, null, key);
    // draw the key's cell empty first, so the fly lands into it instead of
    // the number simply appearing there a step early
    drawLane("laneKey", [null], "key", 0, undefined);
    moveValue("laneV", i, "laneKey", 0, key);
    await pause(1/2);
    drawLane("laneKey", [key], "key", 0, undefined);   // it has landed
    await pause(1/4);

    var j = i - 1;
    highlight([6]);
    setLoopState(i, j, key);
    // now open the hole in the array itself, where the key used to sit
    drawLaneArray(v, j + 1, -1);
    renderBars(v, j + 1, key, i, -1);
    await pause(1/2);

    while (true){
      highlight([7]);                // j >= 0 && v[j] > key, checked every time
      setLoopState(i, j, key);
      drawLaneArray(v, j + 1, j);
      setPointers(i, j);
      renderBars(v, j + 1, key, i, j >= 0 ? j : -1);
      await pause(1/2);

      if (j < 0){
        // j >= 0 already failed -- v[j] > key is never looked at, so this
        // exit costs no comparison at all.
        break;
      }

      var isGreater = v[j] > key;
      showPopup(v[j], key, isGreater);
      await pause(1);

      if (!isGreater){
        // The condition still ran and came back false: that comparison did
        // happen, but it is charged where the C++ charges it, at the
        // if (j >= 0) check right after the loop -- not here. Leave the
        // popup up so the viewer sees the same comparison the counter is
        // about to react to.
        break;
      }

      // isGreater: the loop body runs, and line 8 is where this comparison
      // is actually counted.
      comparisons++; setCounts();
      addHistory(comparisons, v[j], key, true, i);

      highlight([8]);
      await pause(1/3);

      highlight([9]);
      moveValue("laneV", j, "laneV", j + 1, v[j]);
      await pause(1/2);
      v[j + 1] = v[j];

      highlight([10]);
      shifts++; setCounts();
      await pause(1/4);

      highlight([11]);
      j--;
      hidePopup();
      renderBars(v, j + 1, key, i, -1);
      await pause(1/3);
    }

    // line 13: the comparison that stopped the loop, if it was still in range
    highlight([13]);
    setLoopState(i, j, key);
    await pause(1/3);
    if (j >= 0){
      comparisons++; setCounts();
      addHistory(comparisons, v[j], key, false, i);
    }
    hidePopup();

    // line 14: key drops into the gap it left behind
    highlight([14]);
    moveValue("laneKey", 0, "laneV", j + 1, key);
    await pause(1/2);
    v[j + 1] = key;
    drawLane("laneKey", [], "key", -1, undefined);
    drawLaneArray(v, -1, -1);
    renderBars(v, -1, null, i + 1, -1);
    setLoopState(i, null, null);
    await pause(1/3);
  }

  highlight([15, 16]);              // closing braces: sort() returns
  clearStack();
  setPointers(null, null);
  await pause(1/3);
}

// Draw the array lane, showing the gap (if any) as an empty cell and the
// position under comparison (if any) as the head.
function drawLaneArray(v, gapIndex, headIndex){
  var laneValues = v.slice();
  if (gapIndex >= 0) laneValues[gapIndex] = null;
  drawLane("laneV", laneValues, "dst", headIndex, undefined);
}

// The starter's draw(), kept so the page has something before Sort is pressed.
function draw(values){
  clearStage(values);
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
  comparisons = 0; shifts = 0; setCounts();
  clearHistory(); hidePopup(); clearWorkspace(); clearStack();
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
  highlight([]); hidePopup();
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
  highlight([]); hidePopup();
  clearHistory(); clearWorkspace(); clearStack();
  var values = readNumbers();
  draw(values);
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
renderCode();
clearHistory();
clearWorkspace();
clearStack();
draw(readNumbers());
drawLaneArray(readNumbers(), -1, -1);
