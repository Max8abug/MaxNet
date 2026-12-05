(() => {
  const syncForegroundColor = (event) => {
    if (event.target?.matches?.("#maxpaint-studio [data-color]")) {
      window.setMaxPaintForegroundColor(event.target.value);
    }
  };
  document.addEventListener("input", syncForegroundColor, true);
  document.addEventListener("change", syncForegroundColor, true);

  const waitForEditor = () => {
    const canvas = window.$canvas?.[0];
    const area = window.$canvas_area?.[0];
    if (!canvas || !area) return setTimeout(waitForEditor, 100);
    install(canvas, area);
  };

  function install(canvas, area) {
    const makeLayer = (name, source) => {
      const bitmap = document.createElement("canvas");
      bitmap.width = canvas.width;
      bitmap.height = canvas.height;
      if (source) bitmap.getContext("2d").drawImage(source, 0, 0);
      return { name, bitmap, visible: true, opacity: 1 };
    };
    const cloneLayer = (layer) => ({
      ...layer,
      bitmap: makeLayer(layer.name, layer.bitmap).bitmap,
    });
    let frames = [{ layers: [makeLayer("Layer 1", canvas)], active: 0 }];
    let current = 0;
    let playing = false;
    let playTimer;
    let lastComposite = "";
    let editingLayerCanvas = false;
    let libraryDb;
    let artworkId = null;
    let artworkTitle = "";
    let autosaveTimer;
    let manager;
    let managerNotice;
    let loadingProject = false;
    let lastCanvasSize = { width: canvas.width, height: canvas.height };
    const sizeSnapshots = new Map();

    const openLibraryDb = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("maxpaint-art-library", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("artworks", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const libraryTransaction = (mode, action) => new Promise((resolve, reject) => {
      const transaction = libraryDb.transaction("artworks", mode);
      const request = action(transaction.objectStore("artworks"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
    const listArtworks = () => libraryTransaction("readonly", (store) => store.getAll());
    const saveArtworkRecord = (record) => libraryTransaction("readwrite", (store) => store.put(record));
    const deleteArtworkRecord = (id) => libraryTransaction("readwrite", (store) => store.delete(id));

    const signature = () => {
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let hash = 2166136261;
      for (let i = 0; i < pixels.length; i += 4) {
        hash = Math.imul(hash ^ pixels[i], 16777619);
        hash = Math.imul(hash ^ pixels[i + 1], 16777619);
        hash = Math.imul(hash ^ pixels[i + 2], 16777619);
        hash = Math.imul(hash ^ pixels[i + 3], 16777619);
      }
      return `${canvas.width}x${canvas.height}:${hash}`;
    };

    const frame = () => frames[current];
    const activeLayer = () => frame().layers[frame().active];
    let drawingActive = false;
    let underlayPreview;
    let activePreview;
    let overlayPreview;
    const positionLayerPreviews = () => {
      if (!underlayPreview) return;
      const rect = canvas.getBoundingClientRect();
      for (const preview of [underlayPreview, activePreview, overlayPreview]) {
        preview.style.left = `${rect.left}px`;
        preview.style.top = `${rect.top}px`;
        preview.style.width = `${rect.width}px`;
        preview.style.height = `${rect.height}px`;
      }
    };
    const updateActivePreview = () => {
      if (!drawingActive || !activePreview) return;
      const ctx = activePreview.getContext("2d");
      ctx.clearRect(0, 0, activePreview.width, activePreview.height);
      ctx.drawImage(canvas, 0, 0);
      positionLayerPreviews();
    };
    const showLayerPreviews = () => {
      const selectedIndex = frame().active;
      const makePreview = (className, zIndex) => {
        const preview = document.createElement("canvas");
        preview.className = className;
        preview.width = canvas.width;
        preview.height = canvas.height;
        Object.assign(preview.style, {
          position: "fixed",
          zIndex: String(zIndex),
          pointerEvents: "none",
          margin: "0",
          padding: "0",
          border: "0",
          imageRendering: getComputedStyle(canvas).imageRendering,
        });
        document.body.append(preview);
        return preview;
      };
      underlayPreview = makePreview("maxpaint-layer-underlay", 2147482997);
      activePreview = makePreview("maxpaint-layer-active-preview", 2147482998);
      overlayPreview = makePreview("maxpaint-layer-overlay", 2147482999);
      const drawRange = (preview, layers) => {
        const ctx = preview.getContext("2d");
        layers.forEach((layer) => {
          if (!layer.visible) return;
          ctx.globalAlpha = layer.opacity;
          ctx.drawImage(layer.bitmap, 0, 0);
        });
        ctx.globalAlpha = 1;
      };
      drawRange(underlayPreview, frame().layers.slice(0, selectedIndex));
      drawRange(overlayPreview, frame().layers.slice(selectedIndex + 1));
      activePreview.style.opacity = activeLayer().visible ? String(activeLayer().opacity) : "0";
      drawingActive = true;
      canvas.style.visibility = "hidden";
      updateActivePreview();
      window.addEventListener("scroll", positionLayerPreviews, true);
      window.addEventListener("resize", positionLayerPreviews);
    };
    const hideLayerPreviews = () => {
      drawingActive = false;
      for (const preview of [underlayPreview, activePreview, overlayPreview]) preview?.remove();
      underlayPreview = activePreview = overlayPreview = undefined;
      canvas.style.visibility = "";
      window.removeEventListener("scroll", positionLayerPreviews, true);
      window.removeEventListener("resize", positionLayerPreviews);
    };
    const drawActive = () => {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(activeLayer().bitmap, 0, 0);
      editingLayerCanvas = true;
      showLayerPreviews();
    };
    const composite = () => {
      hideLayerPreviews();
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frame().layers.forEach((layer) => {
        if (!layer.visible) return;
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(layer.bitmap, 0, 0);
      });
      ctx.globalAlpha = 1;
      editingLayerCanvas = false;
      lastComposite = signature();
    };
    const resizeLayers = () => {
      const width = canvas.width;
      const height = canvas.height;
      if (width === lastCanvasSize.width && height === lastCanvasSize.height) return;
      const previousSize = lastCanvasSize;
      const previousKey = `${previousSize.width}x${previousSize.height}`;
      const nextKey = `${width}x${height}`;
      if (!sizeSnapshots.has(nextKey)) {
        const layerCount = frames.reduce((total, item) => total + item.layers.length, 0);
        if (width * height * layerCount > 64000000) {
          alert("That resize would use too much memory for the current layers and frames. Reduce the canvas size or simplify the animation first.");
          window.maxpaintResizeCanvas(previousSize.width, previousSize.height, { name: "Cancel MaxPaint Resize" });
          return;
        }
      }
      sizeSnapshots.set(previousKey, { frames, current });
      if (sizeSnapshots.size > 8) sizeSnapshots.delete(sizeSnapshots.keys().next().value);

      const cached = sizeSnapshots.get(nextKey);
      if (cached) {
        frames = cached.frames;
        current = Math.min(cached.current, frames.length - 1);
        sizeSnapshots.delete(nextKey);
      } else {
        const padding = width > previousSize.width || height > previousSize.height
          ? canvas.getContext("2d").getImageData(
            width > previousSize.width ? previousSize.width : 0,
            height > previousSize.height ? previousSize.height : 0, 1, 1,
          ).data
          : null;
        frames = frames.map((item) => ({
          active: item.active,
          layers: item.layers.map((layer) => {
            const resized = makeLayer(layer.name);
            resized.visible = layer.visible;
            resized.opacity = layer.opacity;
            resized.bitmap.width = width;
            resized.bitmap.height = height;
            resized.bitmap.getContext("2d").drawImage(layer.bitmap, 0, 0);
            return resized;
          }),
        }));
        if (padding?.[3] && (width > previousSize.width || height > previousSize.height)) {
          for (const item of frames) {
            let background = item.layers[0];
            const ctx = background.bitmap.getContext("2d");
            ctx.fillStyle = `rgba(${padding[0]},${padding[1]},${padding[2]},${padding[3] / 255})`;
            if (width > previousSize.width) ctx.fillRect(previousSize.width, 0, width - previousSize.width, height);
            if (height > previousSize.height) ctx.fillRect(0, previousSize.height, Math.min(width, previousSize.width), height - previousSize.height);
          }
        }
      }
      lastCanvasSize = { width, height };
      composite();
      refresh();
      if (!loadingProject) scheduleAutosave();
    };
    new MutationObserver(resizeLayers).observe(canvas, {
      attributes: true,
      attributeFilter: ["width", "height"],
    });
    const saveActive = () => {
      if (!editingLayerCanvas) return;
      const layer = activeLayer();
      const ctx = layer.bitmap.getContext("2d");
      ctx.clearRect(0, 0, layer.bitmap.width, layer.bitmap.height);
      ctx.drawImage(canvas, 0, 0);
      editingLayerCanvas = false;
      composite();
    };
    const panel = document.createElement("section");
    panel.id = "maxpaint-studio";
    panel.innerHTML = `
      <header><strong>MaxPaint Studio</strong><input data-title aria-label="Artwork title" value="Untitled"><button data-action="library">Library</button><button data-action="hide">−</button></header>
      <div class="mp-tools">
        <label>Color <input type="color" value="#000000" data-color></label>
        <button data-action="apply-color">Apply</button>
        <label>Frame rate <input type="number" min="1" max="24" value="6" data-fps></label>
        <button data-action="add-frame">Add frame</button>
        <button data-action="play">Play</button>
        <button data-action="export">Export WebM</button>
        <button data-action="save-project">Save project</button>
        <button data-action="open-project">Open project</button>
        <input type="file" accept=".maxpaint.json,application/json" data-project-file hidden>
      </div>
      <div class="mp-frames" aria-label="Animation frames"></div>
      <div class="mp-layers" aria-label="Layers"></div>
      <footer><button data-action="add-layer">Add layer</button><button data-action="remove-layer">Delete layer</button></footer>`;
    const style = document.createElement("style");
    style.textContent = `
      #maxpaint-studio{position:fixed;right:10px;top:32px;width:265px;max-height:calc(100vh - 42px);overflow:auto;z-index:2147483001;background:#e8e6df;color:#171717;border:2px solid #fff;box-shadow:2px 2px 6px #0008;font:12px Arial,sans-serif}
      #maxpaint-studio header,#maxpaint-studio footer,.mp-tools{display:flex;align-items:center;gap:5px;padding:6px;border-bottom:1px solid #999}
      #maxpaint-studio header strong{flex:1}.mp-tools{flex-wrap:wrap}.mp-tools label{display:flex;align-items:center;gap:4px}
      #maxpaint-studio button{font:inherit;padding:3px 5px}.mp-layers,.mp-frames{padding:5px;display:grid;gap:3px}
      .mp-row{display:flex;gap:5px;align-items:center;padding:3px;background:#fff;border:1px solid #aaa}
      .mp-row.active{outline:2px solid #287ac0}.mp-row span{flex:1}.mp-frames{grid-template-columns:repeat(4,1fr)}
      .mp-frame{height:42px;background:#fff;border:1px solid #777;padding:2px}.mp-frame canvas{width:100%;height:100%;object-fit:contain}
      #maxpaint-studio input[type=color]{width:28px;height:24px;padding:0;border:0}
      #maxpaint-studio.collapsed>:not(header){display:none}#maxpaint-studio[hidden]{display:none}`;
    document.head.append(style);
    document.body.append(panel);
    const layerList = panel.querySelector(".mp-layers");
    const frameList = panel.querySelector(".mp-frames");
    const managerStyle = document.createElement("style");
    managerStyle.textContent = `
      #maxpaint-library{position:fixed;inset:0;z-index:2147483500;overflow:auto;background:#dfe8f2;color:#142237;font:14px Arial,sans-serif;padding:28px;box-sizing:border-box}
      #maxpaint-library h1{margin:0 0 8px;font-size:28px}#maxpaint-library p{margin:0 0 18px;color:#46566b}
      #maxpaint-library .mp-library-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
      #maxpaint-library .mp-library-actions{display:flex;gap:8px}#maxpaint-library button{padding:8px 12px;cursor:pointer}
      #maxpaint-library .mp-art-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px}
      #maxpaint-library .mp-art-card{background:#fff;border:1px solid #aab9ca;border-radius:8px;overflow:hidden;box-shadow:0 2px 5px #23364b20}
      #maxpaint-library .mp-art-card img{width:100%;height:130px;object-fit:contain;background:#f6f8fb}
      #maxpaint-library .mp-art-info{padding:10px}#maxpaint-library .mp-art-info strong{display:block;margin-bottom:5px;overflow-wrap:anywhere}
      #maxpaint-library .mp-art-actions{display:flex;gap:6px;margin-top:8px}#maxpaint-library .mp-art-actions button:first-child{flex:1}
      #maxpaint-library .mp-empty{padding:24px;background:#fff;border:1px dashed #8da0b4;border-radius:8px}
      @media(max-width:520px){#maxpaint-library{padding:14px}#maxpaint-library .mp-library-head{align-items:flex-start}}`;
    document.head.append(managerStyle);
    manager = document.createElement("main");
    manager.id = "maxpaint-library";
    manager.innerHTML = `<div class="mp-library-head"><div><h1>MaxPaint</h1><p>Your art library is saved in this browser.</p></div><div class="mp-library-actions"><button data-library="new">New canvas</button><button data-library="import">Import project</button><input type="file" accept=".maxpaint.json,application/json" data-library-file hidden></div></div><p data-library-notice></p><h2>Recently closed</h2><div class="mp-art-grid" data-recovery-grid></div><h2>Your art</h2><div class="mp-art-grid" data-art-grid></div>`;
    document.body.append(manager);
    managerNotice = manager.querySelector("[data-library-notice]");

    const serializeProject = () => {
      if (!editingLayerCanvas && lastComposite && signature() !== lastComposite) {
        frame().layers = [makeLayer("Imported artwork", canvas)];
        frame().active = 0;
        composite();
        refresh();
      }
      saveActive();
      return {
        version: 1, width: canvas.width, height: canvas.height, current,
        fps: Number(panel.querySelector("[data-fps]").value) || 6,
        frames: frames.map((item) => ({
          active: item.active,
          layers: item.layers.map((layer) => ({
            name: layer.name, visible: layer.visible, opacity: layer.opacity,
            data: layer.bitmap.toDataURL("image/png"),
          })),
        })),
        thumbnail: canvas.toDataURL("image/png"),
      };
    };
    const loadProject = async (project) => {
      if (project.version !== 1 || !Array.isArray(project.frames) || !project.frames.length) {
        throw new Error("This is not a supported MaxPaint project.");
      }
      if (!Number.isSafeInteger(project.width) || !Number.isSafeInteger(project.height)
        || project.width < 1 || project.height < 1 || project.width * project.height > 64000000) {
        throw new Error("The project canvas dimensions are invalid or too large.");
      }
      if (project.width !== canvas.width || project.height !== canvas.height) {
        if (typeof window.maxpaintResizeCanvas !== "function") {
          throw new Error("MaxPaint could not resize the canvas for this project.");
        }
        loadingProject = true;
        try {
          window.maxpaintResizeCanvas(project.width, project.height, { name: "Open MaxPaint Project" });
          await new Promise((resolve) => setTimeout(resolve, 0));
        } finally {
          loadingProject = false;
        }
        resizeLayers();
        if (project.width !== canvas.width || project.height !== canvas.height) {
          throw new Error("The canvas could not be resized to the project dimensions.");
        }
      }
      const loadedFrames = await Promise.all(project.frames.map(async (savedFrame) => {
        if (!Array.isArray(savedFrame.layers) || !savedFrame.layers.length) throw new Error("A frame has no layers.");
        return {
          active: Math.max(0, Math.min(savedFrame.layers.length - 1, savedFrame.active | 0)),
          layers: await Promise.all(savedFrame.layers.map(async (savedLayer) => {
            if (typeof savedLayer.data !== "string" || !savedLayer.data.startsWith("data:image/png")) {
              throw new Error("A layer image in this project is invalid.");
            }
            const image = new Image();
            image.src = savedLayer.data;
            await image.decode();
            const layer = makeLayer(String(savedLayer.name || "Layer"), image);
            layer.visible = savedLayer.visible !== false;
            layer.opacity = Math.max(0, Math.min(1, Number(savedLayer.opacity) || 0));
            return layer;
          })),
        };
      }));
      frames = loadedFrames;
      current = Math.max(0, Math.min(frames.length - 1, project.current | 0));
      panel.querySelector("[data-fps]").value = String(Math.max(1, Math.min(24, Number(project.fps) || 6)));
      composite();
      refresh();
    };
    const setEditorVisible = (visible) => {
      window.$app[0].style.display = visible ? "" : "none";
      panel.style.display = visible ? "" : "none";
      manager.hidden = visible;
    };
    const scheduleAutosave = () => {
      if (!libraryDb || !artworkId) return;
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(async () => {
        try {
          const project = serializeProject();
          await saveArtworkRecord({
            id: artworkId, title: artworkTitle, updatedAt: Date.now(),
            status: "editing", project, thumbnail: project.thumbnail,
          });
        } catch (error) {
          console.warn("MaxPaint autosave failed", error);
          managerNotice.textContent = "Autosave failed. Use Save project to download a backup.";
        }
      }, 350);
    };
    const renderLibrary = async () => {
      const records = (await listArtworks()).sort((a, b) => b.updatedAt - a.updatedAt);
      const recentGrid = manager.querySelector("[data-recovery-grid]");
      const artGrid = manager.querySelector("[data-art-grid]");
      recentGrid.replaceChildren();
      artGrid.replaceChildren();
      const recent = records.filter((item) => item.status === "closed" || item.status === "editing").slice(0, 8);
      const cardFor = (item, recovery) => {
        const card = document.createElement("article");
        card.className = "mp-art-card";
        const image = document.createElement("img");
        image.alt = ""; image.src = item.thumbnail || item.project.thumbnail || "";
        const info = document.createElement("div");
        info.className = "mp-art-info";
        const name = document.createElement("strong"); name.textContent = item.title || "Untitled";
        const date = document.createElement("small");
        date.textContent = `${recovery ? "Recently closed · " : ""}${new Date(item.updatedAt).toLocaleString()}`;
        const actions = document.createElement("div"); actions.className = "mp-art-actions";
        const open = document.createElement("button"); open.textContent = recovery ? "Restore" : "Open";
        open.onclick = async () => {
          try {
            await loadProject(item.project);
            artworkId = item.id; artworkTitle = item.title || "Untitled";
            panel.querySelector("[data-title]").value = artworkTitle;
            setEditorVisible(true); scheduleAutosave();
          } catch (error) { managerNotice.textContent = `Could not restore drawing: ${error.message}`; }
        };
        const remove = document.createElement("button"); remove.textContent = "Delete";
        remove.onclick = async () => {
          if (!confirm(`Delete “${item.title || "Untitled"}” from this browser?`)) return;
          await deleteArtworkRecord(item.id); renderLibrary();
        };
        actions.append(open, remove); info.append(name, date, actions); card.append(image, info);
        return card;
      };
      recent.forEach((item) => recentGrid.append(cardFor(item, true)));
      records.forEach((item) => artGrid.append(cardFor(item, false)));
      if (!recent.length) recentGrid.innerHTML = `<div class="mp-empty">No recently closed drawings yet.</div>`;
      if (!records.length) artGrid.innerHTML = `<div class="mp-empty">Your art will appear here. Start a canvas or import a MaxPaint project.</div>`;
    };
    const createNewArtwork = () => {
      artworkTitle = prompt("Name your new drawing", "Untitled drawing") || "Untitled drawing";
      artworkId = crypto.randomUUID();
      const ctx = canvas.getContext("2d");
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      frames = [{ layers: [makeLayer("Layer 1", canvas)], active: 0 }];
      current = 0;
      panel.querySelector("[data-title]").value = artworkTitle;
      composite(); refresh(); setEditorVisible(true); scheduleAutosave();
    };
    manager.querySelector("[data-library=new]").onclick = createNewArtwork;
    manager.querySelector("[data-library=import]").onclick = () => manager.querySelector("[data-library-file]").click();
    manager.querySelector("[data-library-file]").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const project = JSON.parse(await file.text());
        await loadProject(project);
        artworkTitle = file.name.replace(/\.maxpaint\.json$/i, "") || "Imported artwork";
        artworkId = crypto.randomUUID();
        panel.querySelector("[data-title]").value = artworkTitle;
        setEditorVisible(true); scheduleAutosave();
      } catch (error) { managerNotice.textContent = `Could not import project: ${error.message}`; }
      finally { event.target.value = ""; }
    });
    window.addEventListener("pagehide", () => {
      if (!libraryDb || !artworkId) return;
      clearTimeout(autosaveTimer);
      try {
        const project = serializeProject();
        void saveArtworkRecord({
          id: artworkId, title: artworkTitle, updatedAt: Date.now(),
          status: "closed", project, thumbnail: project.thumbnail,
        });
      } catch (error) { console.warn("Could not mark MaxPaint work for recovery", error); }
    });
    const refresh = () => {
      layerList.replaceChildren();
      frame().layers.forEach((layer, i) => {
        const row = document.createElement("div");
        row.className = `mp-row ${i === frame().active ? "active" : ""}`;
        row.innerHTML = `<input type="checkbox" ${layer.visible ? "checked" : ""} aria-label="Show layer"><span></span><input type="range" min="0" max="100" value="${layer.opacity * 100}" aria-label="Layer opacity">`;
        row.querySelector("span").textContent = layer.name;
        row.querySelector("span").ondblclick = () => {
          const name = prompt("Layer name", layer.name);
          if (name?.trim()) { layer.name = name.trim(); scheduleAutosave(); }
          refresh();
        };
        row.querySelector("span").onclick = () => { frame().active = i; composite(); refresh(); };
        row.querySelector("input[type=checkbox]").onchange = (e) => { layer.visible = e.target.checked; composite(); scheduleAutosave(); };
        row.querySelector("input[type=range]").oninput = (e) => { layer.opacity = Number(e.target.value) / 100; composite(); scheduleAutosave(); };
        layerList.append(row);
      });
      frameList.replaceChildren(...frames.map((item, i) => {
        const button = document.createElement("button");
        button.className = `mp-frame ${i === current ? "active" : ""}`;
        button.title = `Frame ${i + 1}`;
        const thumb = document.createElement("canvas");
        thumb.width = canvas.width; thumb.height = canvas.height;
        item.layers.forEach((layer) => {
          if (!layer.visible) return;
          const ctx = thumb.getContext("2d");
          ctx.globalAlpha = layer.opacity; ctx.drawImage(layer.bitmap, 0, 0); ctx.globalAlpha = 1;
        });
        button.append(thumb); button.onclick = () => { saveActive(); current = i; composite(); refresh(); scheduleAutosave(); };
        return button;
      }));
    };

    area.addEventListener("pointerdown", (event) => {
      if (event.target !== canvas) return;
      if (playing) {
        playing = false;
        clearInterval(playTimer);
        panel.querySelector("[data-action=play]").textContent = "Play";
      }
      if (lastComposite && signature() !== lastComposite) {
        frame().layers = [makeLayer("Imported artwork", canvas)];
        frame().active = 0;
        refresh();
      }
      drawActive();
    }, true);
    window.addEventListener("pointermove", () => {
      if (drawingActive) requestAnimationFrame(updateActivePreview);
    }, true);
    const finishStroke = () => {
      if (!drawingActive) return;
      setTimeout(() => {
        if (!editingLayerCanvas) return;
        saveActive();
        refresh();
        scheduleAutosave();
      }, 0);
    };
    window.addEventListener("pointerup", finishStroke, true);
    window.addEventListener("pointercancel", finishStroke, true);
    window.addEventListener("blur", finishStroke);
    const colorPicker = panel.querySelector("[data-color]");
    const updateColor = () => window.setMaxPaintForegroundColor(colorPicker.value);
    colorPicker.oninput = updateColor;
    colorPicker.onchange = updateColor;
    panel.dataset.version = "3";
    panel.querySelector("[data-action=apply-color]").addEventListener("click", () => updateColor());
    panel.addEventListener("click", async (event) => {
      const action = event.target.dataset.action;
      if (action === "hide") panel.classList.toggle("collapsed");
      if (action === "library") {
        scheduleAutosave();
        await renderLibrary();
        setEditorVisible(false);
      }
      if (action === "apply-color") window.setMaxPaintForegroundColor(colorPicker.value);
      if (action === "add-layer") {
        frame().layers.splice(frame().active + 1, 0, makeLayer(`Layer ${frame().layers.length + 1}`));
        frame().active++; composite(); refresh(); scheduleAutosave();
      }
      if (action === "remove-layer" && frame().layers.length > 1) {
        frame().layers.splice(frame().active, 1);
        frame().active = Math.max(0, frame().active - 1); composite(); refresh(); scheduleAutosave();
      }
      if (action === "add-frame") {
        saveActive();
        frames.splice(current + 1, 0, {
          layers: frame().layers.map(cloneLayer),
          active: frame().active,
        });
        current++; refresh(); scheduleAutosave();
      }
      if (action === "play") {
        playing = !playing;
        event.target.textContent = playing ? "Stop" : "Play";
        clearInterval(playTimer);
        if (playing) playTimer = setInterval(() => {
          current = (current + 1) % frames.length; composite(); refresh();
        }, 1000 / Math.max(1, Number(panel.querySelector("[data-fps]").value) || 6));
      }
      if (action === "export") exportWebM();
      if (action === "save-project") saveProject();
      if (action === "open-project") panel.querySelector("[data-project-file]").click();
    });
    panel.querySelector("[data-project-file]").addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        const project = JSON.parse(await file.text());
        await loadProject(project);
        artworkTitle = file.name.replace(/\.maxpaint\.json$/i, "") || "Imported artwork";
        artworkId = crypto.randomUUID();
        panel.querySelector("[data-title]").value = artworkTitle;
        setEditorVisible(true);
        scheduleAutosave();
      } catch (error) {
        alert(`Could not open project: ${error.message}`);
      } finally {
        event.target.value = "";
      }
    });
    function saveProject() {
      const project = serializeProject();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(project)], { type: "application/json" }));
      link.download = "maxpaint-project.maxpaint.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    function exportWebM() {
      if (!canvas.captureStream || !window.MediaRecorder) return alert("WebM recording is not supported in this browser.");
      const stream = canvas.captureStream(0);
      const videoTrack = stream.getVideoTracks()[0];
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks = [];
      recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      recorder.onstop = () => {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
        link.download = "maxpaint-animation.webm"; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      };
      const old = current;
      recorder.start();
      let i = 0;
      const timer = setInterval(() => {
        current = i++ % frames.length; composite();
        videoTrack.requestFrame?.();
        if (i >= frames.length * 2) {
          clearInterval(timer); current = old; composite(); recorder.stop();
        }
      }, 1000 / Math.max(1, Number(panel.querySelector("[data-fps]").value) || 6));
    }
    panel.querySelector("[data-fps]").addEventListener("change", scheduleAutosave);
    const initializeLibrary = async () => {
      try {
        libraryDb = await openLibraryDb();
        await renderLibrary();
      } catch (error) {
        managerNotice.textContent = `The local art library could not open: ${error.message}`;
      }
    };
    void initializeLibrary();
    refresh();
  }
  waitForEditor();
})();
