// Merge Sort Visualiser
// Author: <your name here>
//
// Part B of the lab. You are writing merge sort again, in JavaScript, and
// showing what it does on screen.
//
// The C++ in Part A runs to completion and prints an answer. That will not work
// here: if you sort the array in a normal loop, the browser paints once at the
// end and the user sees nothing move. So your sort has to pause between steps.
// The sleep() helper below is how you do that.
//
// Read the three helpers, then work through the TODOs in order.

// ---------------------------------------------------------------------------
// Helpers -- provided. You should not need to change these.
// ---------------------------------------------------------------------------

// Pause for ms milliseconds. Use it like:  await sleep(300);
// Any function that uses await must be declared "async".
function sleep(ms){
  return new Promise(function(resolve){ setTimeout(resolve, ms); });
}

// Read the input box and return an array of numbers.
function readNumbers(){
  var text = document.getElementById("numbers").value;
  return text.split(/[,\s]+/)
             .filter(function(s){ return s.length > 0; })
             .map(Number)
             .filter(function(n){ return !isNaN(n); });
}

// Write a message under the controls.
function setStatus(message){
  document.getElementById("status").textContent = message;
}

// ---------------------------------------------------------------------------
// Your code
// ---------------------------------------------------------------------------

// TODO 1. Draw an array of numbers into #stage.
//   Make one element per number. Give each the class "box" and put the number
//   in it. Clear whatever was there first.
//   Get this working before anything else -- press Sort and see the numbers
//   appear. Everything below is easier once you can see something.
function draw(values){

}

// TODO 2. Merge the two sorted halves [lo, mid) and [mid, hi) of v.
//   Same algorithm as your C++, with two additions:
//     - count every comparison you make
//     - await sleep(...) and redraw after each step, so the user sees it
//   Mark the two values you are comparing with the "comparing" class, and
//   values you have placed with "placed", so the viewer can follow along.
async function merge(v, lo, mid, hi){

}

// TODO 3. Sort the half-open range [lo, hi) of v.
//   Fewer than two items is already sorted, so return.
//   Otherwise split at the midpoint, sort each half (remember: await), then
//   merge them.
async function mergeSort(v, lo, hi){

}

// TODO 4. Keep a running count of comparisons and show it on the page.
//   Add somewhere to display it in index.html first.

// ---------------------------------------------------------------------------
// Wiring -- provided.
// ---------------------------------------------------------------------------

document.getElementById("sortBtn").addEventListener("click", async function(){
  var values = readNumbers();
  if (values.length < 2){ setStatus("Give me at least two numbers."); return; }
  setStatus("Sorting...");
  draw(values);
  await mergeSort(values, 0, values.length);
  draw(values);
  setStatus("Done: " + values.join(", "));
});

document.getElementById("resetBtn").addEventListener("click", function(){
  draw(readNumbers());
  setStatus("Ready.");
});

// Draw the starting array as soon as the page loads.
draw(readNumbers());
