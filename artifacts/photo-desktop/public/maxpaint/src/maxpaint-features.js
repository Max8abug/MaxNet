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

    const signature = () => {
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let hash = 2166136261;
      for (let i = 0; i < pixels.length; i += 32) hash = Math.imul(hash ^ pixels[i], 16777619);
      return `${canvas.width}x${canvas.height}:${hash}`;
    };

    const frame = () => frames[current];
    const activeLayer = () => frame().layers[frame().active];
    const drawActive = () => {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(activeLayer().bitmap, 0, 0);
    };
    const composite = () => {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frame().layers.forEach((layer) => {
        if (!layer.visible) return;
        ctx.globalAlpha = layer.opacity;
        ctx.drawImage(layer.bitmap, 0, 0);
      });
      ctx.globalAlpha = 1;
      lastComposite = signature();
    };
    const saveActive = () => {
      const layer = activeLayer();
      const ctx = layer.bitmap.getContext("2d");
      ctx.clearRect(0, 0, layer.bitmap.width, layer.bitmap.height);
      ctx.drawImage(canvas, 0, 0);
      composite();
    };
    const panel = document.createElement("section");
    panel.id = "maxpaint-studio";
    panel.innerHTML = `
      <header><strong>MaxPaint Studio</strong><button data-action="hide">−</button></header>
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
      #maxpaint-studio{position:fixed;right:10px;top:32px;width:265px;max-height:calc(100vh - 42px);overflow:auto;z-index:2147483000;background:#e8e6df;color:#171717;border:2px solid #fff;box-shadow:2px 2px 6px #0008;font:12px Arial,sans-serif}
      #maxpaint-studio header,#maxpaint-studio footer,.mp-tools{display:flex;align-items:center;gap:5px;padding:6px;border-bottom:1px solid #999}
      #maxpaint-studio header strong{flex:1}.mp-tools{flex-wrap:wrap}.mp-tools label{display:flex;align-items:center;gap:4px}
      #maxpaint-studio button{font:inherit;padding:3px 5px}.mp-layers,.mp-frames{padding:5px;display:grid;gap:3px}
      .mp-row{display:flex;gap:5px;align-items:center;padding:3px;background:#fff;border:1px solid #aaa}
      .mp-row.active{outline:2px solid #287ac0}.mp-row span{flex:1}.mp-frames{grid-template-columns:repeat(4,1fr)}
      .mp-frame{height:42px;background:#fff;border:1px solid #777;padding:2px}.mp-frame canvas{width:100%;height:100%;object-fit:contain}
      #maxpaint-studio input[type=color]{width:28px;height:24px;padding:0;border:0}#maxpaint-studio[hidden]{display:none}`;
    document.head.append(style);
    document.body.append(panel);
    const layerList = panel.querySelector(".mp-layers");
    const frameList = panel.querySelector(".mp-frames");
    const refresh = () => {
      layerList.replaceChildren();
      frame().layers.forEach((layer, i) => {
        const row = document.createElement("div");
        row.className = `mp-row ${i === frame().active ? "active" : ""}`;
        row.innerHTML = `<input type="checkbox" ${layer.visible ? "checked" : ""} aria-label="Show layer"><span></span><input type="range" min="0" max="100" value="${layer.opacity * 100}" aria-label="Layer opacity">`;
        row.querySelector("span").textContent = layer.name;
        row.querySelector("span").ondblclick = () => {
          const name = prompt("Layer name", layer.name);
          if (name?.trim()) layer.name = name.trim();
          refresh();
        };
        row.querySelector("span").onclick = () => { frame().active = i; composite(); refresh(); };
        row.querySelector("input[type=checkbox]").onchange = (e) => { layer.visible = e.target.checked; composite(); };
        row.querySelector("input[type=range]").oninput = (e) => { layer.opacity = Number(e.target.value) / 100; composite(); };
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
        button.append(thumb); button.onclick = () => { saveActive(); current = i; composite(); refresh(); };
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
    area.addEventListener("pointerup", (event) => {
      if (event.target === canvas) setTimeout(() => { saveActive(); refresh(); }, 0);
    });
    const colorPicker = panel.querySelector("[data-color]");
    const updateColor = () => window.setMaxPaintForegroundColor(colorPicker.value);
    colorPicker.oninput = updateColor;
    colorPicker.onchange = updateColor;
    panel.dataset.version = "3";
    panel.querySelector("[data-action=apply-color]").addEventListener("click", () => updateColor());
    panel.addEventListener("click", (event) => {
      const action = event.target.dataset.action;
      if (action === "hide") panel.hidden = !panel.hidden;
      if (action === "apply-color") window.setMaxPaintForegroundColor(colorPicker.value);
      if (action === "add-layer") {
        frame().layers.splice(frame().active + 1, 0, makeLayer(`Layer ${frame().layers.length + 1}`));
        frame().active++; composite(); refresh();
      }
      if (action === "remove-layer" && frame().layers.length > 1) {
        frame().layers.splice(frame().active, 1);
        frame().active = Math.max(0, frame().active - 1); composite(); refresh();
      }
      if (action === "add-frame") {
        saveActive();
        frames.splice(current + 1, 0, {
          layers: frame().layers.map(cloneLayer),
          active: frame().active,
        });
        current++; refresh();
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
        if (project.version !== 1 || !Array.isArray(project.frames) || !project.frames.length) {
          throw new Error("This is not a supported MaxPaint project.");
        }
        if (project.width !== canvas.width || project.height !== canvas.height) {
          throw new Error(`Project canvas must be ${canvas.width}×${canvas.height}. Resize the canvas first.`);
        }
        const loadedFrames = await Promise.all(project.frames.map(async (savedFrame) => ({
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
        })));
        if (loadedFrames.some((item) => !item.layers.length)) throw new Error("Every frame needs at least one layer.");
        frames = loadedFrames;
        current = Math.max(0, Math.min(frames.length - 1, project.current | 0));
        panel.querySelector("[data-fps]").value = String(Math.max(1, Math.min(24, Number(project.fps) || 6)));
        composite();
        refresh();
      } catch (error) {
        alert(`Could not open project: ${error.message}`);
      } finally {
        event.target.value = "";
      }
    });
    function saveProject() {
      saveActive();
      const project = {
        version: 1,
        width: canvas.width,
        height: canvas.height,
        current,
        fps: Number(panel.querySelector("[data-fps]").value) || 6,
        frames: frames.map((item) => ({
          active: item.active,
          layers: item.layers.map((layer) => ({
            name: layer.name,
            visible: layer.visible,
            opacity: layer.opacity,
            data: layer.bitmap.toDataURL("image/png"),
          })),
        })),
      };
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
    refresh();
  }
  waitForEditor();
})();
