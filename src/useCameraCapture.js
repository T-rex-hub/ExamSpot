import { useEffect, useRef, useState } from 'react'

export function useCameraCapture() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [capturedImage, setCapturedImage] = useState('')
  const [cameraState, setCameraState] = useState('idle')
  const [cameraError, setCameraError] = useState('')

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error')
      setCameraError('Camera access is not supported in this browser.')
      return false
    }

    try {
      stopCamera()

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      })

      streamRef.current = stream

      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }

      setCameraError('')
      setCameraState('live')
      return true
    } catch {
      setCameraState('error')
      setCameraError('Camera permission was denied or no webcam is available.')
      return false
    }
  }

  function stopCamera() {
    const stream = streamRef.current

    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }

  function captureFrame() {
    const video = videoRef.current

    if (!video || video.readyState < 2) {
      setCameraError('Start the camera before capturing a face image.')
      return ''
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 1280
    canvas.height = video.videoHeight || 720

    const context = canvas.getContext('2d')

    if (!context) {
      setCameraError('Camera capture is not available right now.')
      return ''
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height)

    const frame = canvas.toDataURL('image/jpeg', 0.92)

    setCapturedImage(frame)
    setCameraState('captured')
    setCameraError('')

    return frame
  }

  function resetCapture() {
    setCapturedImage('')
    setCameraError('')
    setCameraState(streamRef.current ? 'live' : 'idle')
  }

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [])

  return {
    videoRef,
    capturedImage,
    cameraState,
    cameraError,
    startCamera,
    stopCamera,
    captureFrame,
    resetCapture,
    setCapturedImage,
  }
}
