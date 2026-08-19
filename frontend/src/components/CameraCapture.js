import { useRef, useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Camera, Upload, RefreshCw, X, Video } from "lucide-react";

// Reusable capture surface. Calls onImage(file, previewUrl) when an image is ready.
export default function CameraCapture({ onImage, preview }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const streamRef = useRef(null);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState("");

  const stopCam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamActive(false);
  }, []);

  useEffect(() => () => stopCam(), [stopCam]);

  const startCam = async () => {
    setCamError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);
    } catch (e) {
      setCamError("Camera unavailable. Use file upload instead.");
    }
  };

  const snap = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], "capture.png", { type: "image/png" });
      onImage(file, URL.createObjectURL(blob));
      stopCam();
    }, "image/png");
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onImage(file, URL.createObjectURL(file));
  };

  return (
    <div className="space-y-4">
      <div className="relative aspect-video w-full bg-[#0A0A0A] border border-border flex items-center justify-center overflow-hidden">
        {preview ? (
          <img src={preview} alt="capture" className="w-full h-full object-contain" data-testid="capture-preview" />
        ) : camActive ? (
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
        ) : (
          <div className="text-center text-muted-foreground">
            <Video className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p className="text-sm font-mono uppercase tracking-widest">No feed</p>
          </div>
        )}
        {camActive && (
          <button data-testid="close-camera-button" onClick={stopCam}
            className="absolute top-3 right-3 h-9 w-9 flex items-center justify-center bg-black/70 border border-border hover:bg-black">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <canvas ref={canvasRef} className="hidden" />
      {camError && <p className="text-xs text-destructive font-mono">{camError}</p>}

      <div className="grid grid-cols-2 gap-3">
        {camActive ? (
          <Button data-testid="snap-photo-button" onClick={snap}
            className="col-span-2 h-14 bg-primary hover:bg-primary/90 text-white gap-2">
            <Camera className="h-5 w-5" /> Capture Photo
          </Button>
        ) : (
          <Button data-testid="open-camera-button" onClick={startCam} variant="outline"
            className="h-14 border-border hover:bg-secondary gap-2">
            <Camera className="h-5 w-5" /> Use Camera
          </Button>
        )}
        <Button data-testid="upload-image-button" onClick={() => fileRef.current?.click()} variant="outline"
          className={`h-14 border-border hover:bg-secondary gap-2 ${camActive ? "hidden" : ""}`}>
          {preview ? <RefreshCw className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
          {preview ? "Replace" : "Upload"}
        </Button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFile} data-testid="file-input" />
      </div>
    </div>
  );
}
