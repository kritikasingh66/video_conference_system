(function () {
  const socket = io({ transports: ["websocket"] });

  let localStream = null;
  const pcs = {}; // peerId -> RTCPeerConnection
  const remoteContainers = {}; // peerId -> video element

  const cfg = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

  const localVideo = document.getElementById("localVideo");
  const remotesEl = document.getElementById("remotes");
  const roomInput = document.getElementById("roomInput");
  const joinBtn = document.getElementById("joinBtn");
  const leaveBtn = document.getElementById("leaveBtn");
  const toggleCamBtn = document.getElementById("toggleCam");
  const toggleMicBtn = document.getElementById("toggleMic");
  const statusEl = document.getElementById("status");

  // Start local camera/mic
  async function startLocal() {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localVideo.srcObject = localStream;
      localVideo.muted = true; // important for echo-free self-view
    } catch (err) {
      alert("Camera/Mic error: " + err.message);
      throw err;
    }
  }

  function makeRemoteVideo(peerId) {
    const v = document.createElement("video");
    v.autoplay = true;
    v.playsInline = true;
    v.controls = false;
    v.volume = 1; // ensure remote audio plays
    const wrapper = document.createElement("div");
    wrapper.appendChild(v);
    remotesEl.appendChild(wrapper);
    remoteContainers[peerId] = v;
    return v;
  }

  function removeRemoteVideo(peerId) {
    const v = remoteContainers[peerId];
    if (v && v.parentNode) v.parentNode.remove();
    delete remoteContainers[peerId];
  }

  function createPeerConnection(peerId, isOfferer = false) {
    const pc = new RTCPeerConnection(cfg);
    pcs[peerId] = pc;

    // add local tracks
    localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));

    // handle remote tracks
    const remoteVideo = makeRemoteVideo(peerId);
    pc.ontrack = (event) => {
      let stream = remoteVideo.srcObject;
      if (!stream) {
        stream = new MediaStream();
        remoteVideo.srcObject = stream;
      }
      stream.addTrack(event.track);
    };

    // ICE candidates
    pc.onicecandidate = (e) => {
      if (e.candidate)
        socket.emit("ice-candidate", {
          target: peerId,
          candidate: e.candidate,
        });
    };

    // create offer if initiator
    if (isOfferer) {
      pc.createOffer()
        .then((o) => pc.setLocalDescription(o))
        .then(() =>
          socket.emit("offer", { target: peerId, sdp: pc.localDescription })
        )
        .catch(console.error);
    }

    return pc;
  }

  // signaling
  socket.on("connect", () => (statusEl.textContent = "Connected"));
  socket.on("joined", (others) => {
    others.forEach((id) => createPeerConnection(id, true));
  });
  socket.on("new-peer", (id) => createPeerConnection(id, false));

  socket.on("offer", async ({ from, sdp }) => {
    const pc = pcs[from] || createPeerConnection(from, false);
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("answer", { target: from, sdp: pc.localDescription });
  });

  socket.on("answer", async ({ from, sdp }) => {
    const pc = pcs[from];
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  });

  socket.on("ice-candidate", async ({ from, candidate }) => {
    const pc = pcs[from];
    if (!pc) return;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (e) {
      console.warn("Failed to add ICE candidate", e);
    }
  });

  socket.on("peer-left", (id) => {
    pcs[id]?.close();
    delete pcs[id];
    removeRemoteVideo(id);
  });

  // UI controls
  joinBtn.onclick = async () => {
    if (!roomInput.value.trim()) return alert("Enter room");
    await startLocal();
    socket.emit("join-room", roomInput.value.trim());
    joinBtn.disabled = true;
    leaveBtn.disabled = false;
    toggleCamBtn.disabled = false;
    toggleMicBtn.disabled = false;
  };

  leaveBtn.onclick = () => {
    Object.values(pcs).forEach((pc) => pc.close());
    for (const id in pcs) delete pcs[id];
    remotesEl.innerHTML = "";
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    localVideo.srcObject = null;
    socket.emit("leave-room");
    joinBtn.disabled = false;
    leaveBtn.disabled = true;
    toggleCamBtn.disabled = true;
    toggleMicBtn.disabled = true;
  };

  toggleCamBtn.onclick = () => {
    const t = localStream?.getVideoTracks()[0];
    if (t) {
      t.enabled = !t.enabled;
      toggleCamBtn.textContent = t.enabled
        ? "Turn Camera Off"
        : "Turn Camera On";
    }
  };

  toggleMicBtn.onclick = () => {
    const t = localStream?.getAudioTracks()[0];
    if (t) {
      t.enabled = !t.enabled;
      toggleMicBtn.textContent = t.enabled ? "Mute" : "Unmute";
    }
  };
})();
