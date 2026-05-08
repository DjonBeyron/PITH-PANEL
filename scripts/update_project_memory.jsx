// Update Project Memory
// Reads memory from "memories project" layer in CONTROL_FINAL,
// picks a new unique (tg, nc) combination, updates memory + TG + NAME_CARD_NUM, saves project.

(function () {

    app.beginUndoGroup("Update Project Memory");

    // -------------------------------------------------------------------------
    // Find CONTROL_FINAL composition
    // -------------------------------------------------------------------------
    var controlComp = null;
    for (var k = 1; k <= app.project.numItems; k++) {
        var it = app.project.item(k);
        if (it instanceof CompItem && it.name === "CONTROL_FINAL") { controlComp = it; break; }
    }
    if (!controlComp) {
        alert("Composition \"CONTROL_FINAL\" not found.");
        app.endUndoGroup();
        return;
    }

    // -------------------------------------------------------------------------
    // Find required layers
    // -------------------------------------------------------------------------
    var memoriesLayer = null;
    var tgLayer       = null;
    var nameCardLayer = null;

    for (var li = 1; li <= controlComp.numLayers; li++) {
        var layer = controlComp.layer(li);
        var n     = layer.name;
        if (n === "memories project") { memoriesLayer = layer; }
        else if (n === "TG")          { tgLayer       = layer; }
        else if (n === "NAME_CARD_NUM") { nameCardLayer = layer; }
    }

    if (!memoriesLayer) { alert("Layer \"memories project\" not found in CONTROL_FINAL."); app.endUndoGroup(); return; }
    if (!tgLayer)       { alert("Layer \"TG\" not found in CONTROL_FINAL.");                app.endUndoGroup(); return; }
    if (!nameCardLayer) { alert("Layer \"NAME_CARD_NUM\" not found in CONTROL_FINAL.");     app.endUndoGroup(); return; }

    // -------------------------------------------------------------------------
    // Parse memory text
    // Expected format:
    //   telegram: [ 3 5 1 2 ]
    //   name Card: [ 1 4 3 5 ]
    // -------------------------------------------------------------------------
    var memText = memoriesLayer.property("Source Text").value.toString();

    var tgMatch = memText.match(/telegram\s*:\s*\[\s*([\d\s]+?)\s*\]/i);
    var ncMatch = memText.match(/name\s*[Cc]ard\s*:\s*\[\s*([\d\s]+?)\s*\]/i);

    if (!tgMatch || !ncMatch) {
        alert("Could not parse memory layer.\nExpected format:\ntelegram: [ 3 5 1 2 ]\nname Card: [ 1 4 3 5 ]");
        app.endUndoGroup();
        return;
    }

    function parseNums(str) {
        var parts = str.replace(/^\s+|\s+$/g, "").split(/\s+/);
        var nums  = [];
        for (var i = 0; i < parts.length; i++) {
            var n = parseInt(parts[i], 10);
            if (!isNaN(n) && n >= 1 && n <= 5) { nums.push(n); }
        }
        return nums;
    }

    var tgMem = parseNums(tgMatch[1]);
    var ncMem = parseNums(ncMatch[1]);

    if (tgMem.length !== 4 || ncMem.length !== 4) {
        alert("Memory must have exactly 4 values each (1-5).\nFound: telegram=" + tgMem.length + ", nameCard=" + ncMem.length);
        app.endUndoGroup();
        return;
    }

    // -------------------------------------------------------------------------
    // Build set of used pairs and used individual values
    // -------------------------------------------------------------------------
    var usedPairs = {};
    var usedTg    = {};
    var usedNc    = {};

    for (var i = 0; i < 4; i++) {
        usedPairs[tgMem[i] + "_" + ncMem[i]] = true;
        usedTg[tgMem[i]] = true;
        usedNc[ncMem[i]] = true;
    }

    // -------------------------------------------------------------------------
    // Score all 25 candidates — lower score = better choice
    //   0 = both values fresh (not seen in memory at all)
    //   1 = one value fresh
    //   2 = neither fresh, but pair not used
    // Skip pairs that appear in usedPairs
    // -------------------------------------------------------------------------
    var buckets = [[], [], []];  // buckets[score] = [ {tg, nc}, ... ]

    for (var tg = 1; tg <= 5; tg++) {
        for (var nc = 1; nc <= 5; nc++) {
            if (usedPairs[tg + "_" + nc]) { continue; }
            var freshCount = (usedTg[tg] ? 0 : 1) + (usedNc[nc] ? 0 : 1);
            var score = 2 - freshCount;  // 0 both fresh, 1 one fresh, 2 neither fresh
            buckets[score].push({ tg: tg, nc: nc });
        }
    }

    // Pick from the best non-empty bucket, randomly
    var chosen = null;
    for (var s = 0; s <= 2; s++) {
        if (buckets[s].length > 0) {
            chosen = buckets[s][Math.floor(Math.random() * buckets[s].length)];
            break;
        }
    }

    // Fallback: all 25 pairs used (shouldn't happen with 4 memory slots)
    if (!chosen) {
        var lastKey = tgMem[3] + "_" + ncMem[3];
        for (var tg = 1; tg <= 5; tg++) {
            for (var nc = 1; nc <= 5; nc++) {
                if (tg + "_" + nc !== lastKey) { chosen = { tg: tg, nc: nc }; break; }
            }
            if (chosen) { break; }
        }
    }

    // -------------------------------------------------------------------------
    // Shift memory left, append new combination
    // -------------------------------------------------------------------------
    var newTgMem = [tgMem[1], tgMem[2], tgMem[3], chosen.tg];
    var newNcMem = [ncMem[1], ncMem[2], ncMem[3], chosen.nc];

    // -------------------------------------------------------------------------
    // Update memory text (preserve surrounding text unchanged)
    // -------------------------------------------------------------------------
    var newMemText = memText
        .replace(/telegram\s*:\s*\[\s*[\d\s]+?\s*\]/i,   "telegram: [ " + newTgMem.join(" ") + " ]")
        .replace(/name\s*[Cc]ard\s*:\s*\[\s*[\d\s]+?\s*\]/i, "name Card: [ " + newNcMem.join(" ") + " ]");

    memoriesLayer.property("Source Text").setValue(newMemText);

    // -------------------------------------------------------------------------
    // Write chosen values into TG and NAME_CARD_NUM
    // -------------------------------------------------------------------------
    tgLayer.property("Source Text").setValue(chosen.tg.toString());
    nameCardLayer.property("Source Text").setValue(chosen.nc.toString());

    // -------------------------------------------------------------------------
    // Save project (overwrite, no dialog)
    // -------------------------------------------------------------------------
    if (!app.project.file) {
        alert("Project has not been saved yet. Please save it manually first.");
        app.endUndoGroup();
        return;
    }

    app.project.save(app.project.file);

    app.endUndoGroup();

}());
