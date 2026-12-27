// Star levels. In each map, "~" is water and "." is floor.
// Columns run along x, rows along z. A star is [x, y, z], y counted from 0.
// "solution" is one way to win: [kind, x, z, turned]. test.js plays each one.
(function (root) {
  "use strict";

  const LEVELS = [
    {
      name: "First star",
      hint: "Stack boxes to touch the star. Try Top view [V] to line up.",
      stars: [[4, 2, 4]],
      kit: { cube: 3 },
      solution: [["cube", 4, 4], ["cube", 4, 4], ["cube", 4, 4]],
    },
    {
      name: "Up, up, up",
      hint: "Big boxes make a good bottom.",
      stars: [[4, 6, 4]],
      kit: { cube: 2, post: 1, crate: 1 },
      solution: [["crate", 4, 4], ["post", 4, 4], ["cube", 4, 4], ["cube", 4, 4]],
    },
    {
      name: "The river",
      hint: "Boxes sink in water. Build a bridge, or lean over it.",
      map: [
        "....~....",
        "....~....",
        "....~....",
        "....~....",
        "....~....",
        "....~....",
        "....~....",
        "....~....",
        "....~....",
      ],
      stars: [[4, 2, 4]],
      kit: { cube: 4, plank: 1 },
      solution: [["cube", 3, 4], ["cube", 3, 4], ["cube", 5, 4], ["cube", 5, 4], ["plank", 3, 4]],
    },
    {
      name: "Lean out",
      hint: "A weight on the back of a plank lets the front reach further.",
      map: [
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
        ".....~~~~",
      ],
      stars: [[6, 3, 4]],
      kit: { cube: 3, plank: 2 },
      solution: [["cube", 4, 4], ["cube", 4, 4], ["plank", 3, 4], ["cube", 3, 4], ["plank", 4, 4]],
    },
    {
      name: "The island",
      hint: "Two stars, one small island. Keep both sides even.",
      map: [
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~...~~~",
        "~~~...~~~",
        "~~~...~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
      ],
      stars: [[1, 2, 4], [7, 2, 4]],
      kit: { plank: 2, beam: 1, slab: 1 },
      solution: [["slab", 3, 3], ["beam", 2, 4], ["plank", 1, 4], ["plank", 5, 4]],
    },
    {
      name: "Over the lake",
      hint: "Two towers the same height can hold a beam.",
      map: [
        ".........",
        ".........",
        ".........",
        "...~~~...",
        "...~~~...",
        "...~~~...",
        ".........",
        ".........",
        ".........",
      ],
      stars: [[4, 5, 4]],
      kit: { cube: 2, post: 2, beam: 1, crate: 1 },
      solution: [["crate", 1, 4], ["post", 2, 4], ["cube", 6, 4], ["cube", 6, 4], ["post", 6, 4], ["beam", 2, 4]],
    },
    {
      name: "One leg",
      hint: "Only one dry square! Turn a beam with R.",
      map: [
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~.~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
        "~~~~~~~~~",
      ],
      stars: [[2, 4, 4], [6, 4, 4], [4, 5, 2], [4, 5, 6]],
      kit: { post: 1, beam: 2, slab: 1 },
      solution: [["post", 4, 4], ["slab", 3, 3], ["beam", 2, 4], ["beam", 4, 2, true]],
    },
    {
      name: "The big reach",
      hint: "High up and far out. Put something heavy at the back.",
      map: [
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
        "....~~~~~",
      ],
      stars: [[7, 6, 4]],
      kit: { cube: 1, beam: 2, slab: 1, crate: 3 },
      solution: [["crate", 2, 4], ["crate", 2, 4], ["slab", 1, 3], ["beam", 1, 4], ["crate", 1, 4], ["beam", 3, 4]],
    },
  ];

  if (typeof module !== "undefined") module.exports = LEVELS;
  else root.LEVELS = LEVELS;
})(this);
