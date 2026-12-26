"""The emulator's microphone and speaker over its gRPC port (emulator -grpc 8554).
  audio.py say clip.wav      speak a clip into the microphone, at real speed
  audio.py record out.wav    save what the phone plays until interrupted
PYTHONPATH must hold emulator_controller_pb2*.py, made from the emulator's own
lib/emulator_controller.proto (README.md)."""
import os, signal, sys, time, wave
import grpc
import emulator_controller_pb2 as pb
import emulator_controller_pb2_grpc as rpc

RATE = 16000
stub = rpc.EmulatorControllerStub(grpc.insecure_channel("127.0.0.1:" + os.environ.get("GRPC_PORT", "8554")))
fmt = pb.AudioFormat(samplingRate=RATE, channels=pb.AudioFormat.Mono, format=pb.AudioFormat.AUD_FMT_S16)

def say(path):
    w = wave.open(path); assert (w.getframerate(), w.getnchannels()) == (RATE, 1), "16 kHz mono wanted"
    pcm = b"\0" * RATE + w.readframes(w.getnframes()) + b"\0" * RATE * 2
    step = RATE * 2 // 50                                   # 20 ms
    def packets():
        t = time.monotonic()
        for i in range(0, len(pcm), step):
            yield pb.AudioPacket(format=fmt, audio=pcm[i:i + step])
            t += 0.02
            time.sleep(max(0, t - time.monotonic()))
    stub.injectAudio(packets())

def record(path):
    w = wave.open(path, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
    call = stub.streamAudio(fmt)
    signal.signal(signal.SIGINT, lambda *_: call.cancel())
    try:
        for p in call: w.writeframes(p.audio)
    except grpc.RpcError: pass
    w.close()

{"say": say, "record": record}[sys.argv[1]](sys.argv[2])
