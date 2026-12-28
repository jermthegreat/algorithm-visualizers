// Bubble Sort Visualiser
// Author: <your name here>
//
// Part B of the lab. You are writing bubble sort again, in JavaScript, and
// showing what it does on screen.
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
    arrow.textContent = "⇄";
    arrow.className = "pairArrow swap";
  } else {
    arrow.textContent = "=";
    arrow.className = "pairArrow";
  }
}

function clearWorkspace(){
  document.getElementById("laneSlice").innerHTML = "";
  showPair(null, null, null);
  setPointers(0, 0);
}

// The state panel: loop state, not a call stack -- i (pass), j (position),
// swapped (bool). Same .stack/.frame styling a recursive lab uses for its
// call stack, so the panel reads as the same feature everywhere.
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
// The structure panel: bars, positioned and swapped by these primitives.
// TODO 1 (below) is the only thing that has to create the elements they
// operate on; once it does, the rest of this section just works.
// ---------------------------------------------------------------------------

var barEls = [];   // barEls[slot] -> the bar element currently sitting there
var total = 0;      // how many numbers we are sorting

function positionBar(el, slot){
  el.style.left = ((slot / total) * 100) + "%";
  el.style.width = (100 / total) + "%";
}

function fitStage(n){
  var root = document.documentElement;
  var font = n <= 16 ? 10 : n <= 32 ? 8 : n <= 48 ? 7 : 6;
  if (root && root.style && root.style.setProperty){
    root.style.setProperty("--barFont", font + "px");
  }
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

// TODO 1. Draw `values` into #bars as height-proportional bars, and fill in
//   barEls/total so the primitives above (positionBar, markComparing,
//   lockTail, moveValue) can find them:
//     - clear #bars, set total = values.length, call fitStage(total)
//     - for each value: make a div, give it class "bar", set its height
//       from the value (taller = bigger -- any scaling that keeps every bar
//       visible works, e.g. map the smallest value to a small height and the
//       largest to a tall one), call positionBar(el, itsIndex) to place it,
//       add a small child element with class "v" holding the number as text
//       so the label sits above the bar, append it to #bars, and store it in
//       barEls[itsIndex]
//     - call setPassBand("Ready.", false)
//   Get this working before anything else -- press Sort and see the bars
//   appear. Everything below is easier once you can see something.
function clearStage(values){

}

// ---------------------------------------------------------------------------
// Your code
// ---------------------------------------------------------------------------

// TODO 2. Sort v in place, pausing between steps so the sort is visible.
//   This is the same algorithm as BubbleSort::sort in Part A -- see that
//   file's comments for the steps. Two additions here:
//     - after every real step, update the on-screen picture: markComparing
//       to show the pair being looked at, showPopup/showPair once you know
//       whether it will swap, moveValue + a swap of v[j]/v[j+1] when it does,
//       lockTail(i + 1) at the end of a pass, and setPassBand(...) saying
//       whether the pass swapped anything or the sort just stopped early
//     - await pause(...) after each redraw so the viewer can see it; a
//       bigger fraction (up to 1) means a longer pause
//   Keep comparisons, swaps and passes (the module-level counters used by
//   setCounts()) up to date as you go: increment the right one at the same
//   point Part A does, and call setCounts() so the header reflects it.
//   renderState(i, j, swapped, activeVar) keeps the loop-state panel honest;
//   call it whenever i, j or swapped changes.
async function bubbleSort(v){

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
  comparisons = 0; swaps = 0; passes = 0; setCounts();
  hidePopup(); clearWorkspace(); clearState();
  clearStage(values);
  setStatus("Sorting...");

  var cancelled = false;
  try {
    await pause(1);
    await bubbleSort(values);
  } catch (e) {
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
  hidePopup();
  clearWorkspace(); clearState();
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
clearWorkspace();
clearState();
clearStage(readNumbers());
