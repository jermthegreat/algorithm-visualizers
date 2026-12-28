// Bubble Sort Visualiser -- INSTRUCTOR REFERENCE SOLUTION
// Not distributed to students.
//
// Draws the array as a row of bars: nothing branches, nothing recurses. Each
// pass walks the unsorted prefix left to right, and the sorted tail grows
// from the right one bar at a time. The whole lesson is in two things a
// bar-chart redraw would hide: the tail *locking* the instant a pass ends,
// and a pass that finds nothing to swap ending the sort right there.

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
  document.getElementById("passes").textContent = passes;
}

// Pop the current comparison up over the bars.
function showPopup(a, b, willSwap){
  var el = document.getElementById("popup");
  el.innerHTML = "";
  var main = document.createTextNode(a + "  >  " + b + " ?");
  el.appendChild(main);
  var v = document.createElement("span");
  v.className = "verdict";
  v.textContent = willSwap ? "yes → swap" : "no → stays";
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
function addHistory(n, a, b, willSwap, pass){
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
    a + " > " + b + "   pass " + pass));

  var took = document.createElement("span");
  took.className = "took";
  took.textContent = willSwap ? "swap" : "no swap";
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
// The workspace: v[j] and v[j+1] lifted out, and the slice of the array
// they live in right now.
// ---------------------------------------------------------------------------

// Draw one lane. `cells` are the values, `heads` is an array of indices the
// code is currently looking at, `lockedFrom` is the first index already
// locked by an earlier pass (out of play this pass).
function drawLane(id, values, heads, lockedFrom){
  var lane = document.getElementById(id);
  lane.innerHTML = "";
  for (var i = 0; i < values.length; i++){
    var c = document.createElement("div");
    var k = "wcell";
    if (heads && heads.indexOf(i) !== -1) k += " head";
    else if (lockedFrom !== undefined && i >= lockedFrom) k += " used";
    c.className = k;
    c.textContent = values[i];
    lane.appendChild(c);
  }
}

function setPointers(i, j){
  document.getElementById("ptrI").textContent = "i = " + i;
  document.getElementById("ptrJ").textContent = "j = " + j;
}

// Show (or clear) the lifted-out pair. `willSwap` is null while the verdict
// is still unknown, so the cells read as "under inspection" before the
// comparison resolves.
function showPair(a, b, willSwap){
  var ca = document.getElementById("pairA");
  var cb = document.getElementById("pairB");
  var arrow = document.getElementById("pairArrow");
  if (a === null){
    ca.textContent = "."; ca.className = "pairCell empty";
    cb.textContent = "."; cb.className = "pairCell empty";
    arrow.textContent = "—";
    arrow.className = "pairArrow";
    return;
  }
  ca.textContent = a; ca.className = "pairCell" + (willSwap ? " swap" : "");
  cb.textContent = b; cb.className = "pairCell" + (willSwap ? " swap" : "");
  if (willSwap === null){
    arrow.textContent = "?";
    arrow.className = "pairArrow";
  } else if (willSwap){
    // the right value is smaller, so it is about to move left of the left one
    arrow.textContent = "⇄";              // swap glyph: they trade places
    arrow.className = "pairArrow swap";
  } else {
    arrow.textContent = "=";                   // already in order: nothing moves
    arrow.className = "pairArrow";
  }
}

function clearWorkspace(){
  document.getElementById("laneSlice").innerHTML = "";
  showPair(null, null, null);
  setPointers(0, 0);
}

// ---------------------------------------------------------------------------
// The state panel: loop state, not a call stack -- i (pass), j (position),
// swapped (bool). Same .stack/.frame styling as a recursive lab's call
// stack, so the panel reads as the same feature everywhere.
// ---------------------------------------------------------------------------

function renderState(i, j, swapped, active){
  var el = document.getElementById("stack");
  el.innerHTML = "";

  var rows = [
    { id: "i", text: "i = " + i, tag: "pass" },
    { id: "j", text: (j === null ? "j = --" : "j = " + j), tag: "position" },
    { id: "swapped", text: "swapped = " + (swapped ? "true" : "false"), tag: "" }
  ];
  for (var r = 0; r < rows.length; r++){
    var row = document.createElement("div");
    var isActive = (rows[r].id === active);
    var isFlagged = (rows[r].id === "swapped" && swapped);
    row.className = "frame" + (isActive ? " top" : "") + (isFlagged ? " merging" : "");

    var arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.textContent = isActive ? "▶" : "";
    row.appendChild(arrow);

    row.appendChild(document.createTextNode(rows[r].text));

    if (rows[r].tag){
      var lvl = document.createElement("span");
      lvl.className = "lvl";
      lvl.textContent = rows[r].tag;
      row.appendChild(lvl);
    }
    el.appendChild(row);
  }
}

function clearState(){
  var el = document.getElementById("stack");
  el.innerHTML = "";
  var e = document.createElement("div");
  e.className = "empty";
  e.textContent = "not running";
  el.appendChild(e);
}

var comparisons = 0;
var swaps = 0;
var passes = 0;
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
  "void BubbleSort::sort(std::vector<int>& v){",
  "  comparisons_ = 0;",
  "  swaps_ = 0;",
  "  passes_ = 0;",
  "  int n = (int)v.size();",
  "  bool swapped = true;",
  "  for (int i = 0; i < n - 1 && swapped; ++i){",
  "    swapped = false;",
  "    for (int j = 0; j < n - 1 - i; ++j){",
  "      ++comparisons_;",
  "      if (v[j] > v[j + 1]){",
  "        int tmp = v[j];",
  "        v[j] = v[j + 1];",
  "        v[j + 1] = tmp;",
  "        ++swaps_;",
  "        swapped = true;",
  "      }",
  "    }",
  "    ++passes_;",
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
// The structure panel: the array as bars. The sorted tail grows from the
// right, and a locked bar looks locked -- not just a different colour, a
// different border and fill, same treatment the code panel gives the line
// that is currently running.
// ---------------------------------------------------------------------------

var barEls = [];   // barEls[slot] -> the bar element currently sitting there
var total = 0;      // how many numbers we are sorting

function positionBar(el, slot){
  el.style.left = ((slot / total) * 100) + "%";
  el.style.width = (100 / total) + "%";
}

function fitStage(n){
  var root = document.documentElement;
  // A gap wide enough at n=8 gets cramped at n=64; scale the value label
  // down rather than let it overlap its neighbours.
  var font = n <= 16 ? 10 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--barFont", font + "px");
  }
}

function clearStage(values){
  var bars = document.getElementById("bars");
  bars.innerHTML = "";
  barEls = [];
  total = values.length;
  fitStage(total);
  if (total === 0) return;

  var lo = Math.min.apply(null, values);
  var hi = Math.max.apply(null, values);
  var span = (hi - lo) || 1;
  var MINH = 18, MAXH = 130;

  for (var i = 0; i < values.length; i++){
    var el = document.createElement("div");
    el.className = "bar";
    var h = MINH + ((values[i] - lo) / span) * (MAXH - MINH);
    el.style.height = h + "px";
    positionBar(el, i);

    var v = document.createElement("div");
    v.className = "v";
    v.style.fontSize = "var(--barFont, 10px)";
    v.textContent = values[i];
    el.appendChild(v);

    bars.appendChild(el);
    barEls[i] = el;
  }
  setPassBand("Ready.", false);
}

function setPassBand(text, stopped){
  var el = document.getElementById("passBand");
  el.textContent = text;
  el.className = "passBand" + (stopped ? " stopped" : "");
}

// Mark (or clear) the two bars under comparison right now.
function markComparing(j, k, on){
  if (barEls[j]) barEls[j].className = "bar" + (on ? " comparing" : "");
  if (barEls[k]) barEls[k].className = "bar" + (on ? " comparing" : "");
}

// Lock the last `count` slots: the sorted tail, final as of this pass.
function lockTail(count){
  for (var s = total - count; s < total; s++){
    if (s >= 0 && barEls[s]) barEls[s].className = "bar locked";
  }
}

// Swap the two bar elements' slots. Left is a CSS transition (--moveTime),
// so this is the fly animation for this lab: the value never redraws, it
// physically changes places.
function moveValue(j, k){
  var a = barEls[j], b = barEls[k];
  if (!a || !b) return;
  barEls[j] = b; barEls[k] = a;
  positionBar(b, j);
  positionBar(a, k);
}

// ---------------------------------------------------------------------------
// Bubble sort
// ---------------------------------------------------------------------------

async function bubbleSort(v){
  comparisons = 0; swaps = 0; passes = 0; setCounts();
  var n = v.length;
  var swapped = true;

  highlight([2, 3, 4, 5, 6]);           // reset counters, read n, swapped = true
  renderState(0, null, false, null);
  await pause(1/2);

  for (var i = 0; i < n - 1 && swapped; i++){
    highlight([7]);                     // outer loop condition
    renderState(i, null, swapped, "i");
    await pause(1/3);

    swapped = false;
    highlight([8]);
    renderState(i, null, swapped, "swapped");
    await pause(1/4);

    for (var j = 0; j < n - 1 - i; j++){
      highlight([9]);                   // inner loop condition
      renderState(i, j, swapped, "j");
      showPair(v[j], v[j + 1], null);
      drawLane("laneSlice", v, [j, j + 1], n - i);
      setPointers(i, j);
      markComparing(j, j + 1, true);
      await pause(1/2);

      comparisons++; setCounts();
      highlight([10]);
      await pause(1/3);

      var willSwap = v[j] > v[j + 1];
      highlight([11]);
      showPopup(v[j], v[j + 1], willSwap);
      showPair(v[j], v[j + 1], willSwap);
      addHistory(comparisons, v[j], v[j + 1], willSwap, i);
      await pause(1);

      if (willSwap){
        highlight([12, 13, 14]);
        await pause(1/2);
        moveValue(j, j + 1);
        var tmp = v[j]; v[j] = v[j + 1]; v[j + 1] = tmp;
        swaps++; swapped = true;
        setCounts();
        highlight([15, 16]);
        renderState(i, j, swapped, "swapped");
        await pause(1/2);
      }

      markComparing(j, j + 1, false);
      hidePopup();
    }

    highlight([19]);
    passes++; setCounts();
    lockTail(i + 1);
    if (!swapped){
      setPassBand("Pass " + (i + 1) + " made no swaps — already sorted. Stopping early.", true);
    } else {
      setPassBand("Pass " + (i + 1) + " done. The largest remaining value is now locked in.", false);
    }
    await pause(1/2);
  }

  // Whether the loop stopped on the early-exit flag or ran out of passes,
  // the whole array is sorted now -- lock everything so the picture agrees
  // with the counters.
  lockTail(total);
  showPair(null, null, null);
  document.getElementById("laneSlice").innerHTML = "";
  highlight([]);
  hidePopup();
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
  comparisons = 0; swaps = 0; passes = 0; setCounts();
  clearHistory(); hidePopup(); clearWorkspace(); clearState();
  clearStage(values);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await bubbleSort(values);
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
             swaps + " swaps, " + passes + " passes)");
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
  comparisons = 0; swaps = 0; passes = 0; setCounts();
  highlight([]); hidePopup();
  clearHistory(); clearWorkspace(); clearState();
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
clearState();
clearStage(readNumbers());
