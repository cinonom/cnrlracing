import asyncio
import base64
import hashlib
import http.server
import os
import socket
import struct
import threading

HTTP_PORT = 8080
WS_PORT = 8765
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

clients = set()


class MobileHTTPHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self.path = "/mobile.html"
        return super().do_GET()

    def log_message(self, format, *args):
        pass


def start_http():
    server = http.server.ThreadingHTTPServer(("0.0.0.0", HTTP_PORT), MobileHTTPHandler)
    server.serve_forever()


def encode_ws_text(msg: str) -> bytes:
    data = msg.encode("utf-8")
    n = len(data)
    if n < 126:
        header = struct.pack("!BB", 0x81, n)
    elif n < 65536:
        header = struct.pack("!BBH", 0x81, 126, n)
    else:
        header = struct.pack("!BBQ", 0x81, 127, n)
    return header + data


async def read_ws_frame(reader: asyncio.StreamReader):
    hdr = await reader.readexactly(2)
    b1, b2 = hdr[0], hdr[1]
    opcode = b1 & 0x0F
    if opcode == 0x8:
        return None
    masked = (b2 & 0x80) != 0
    length = b2 & 0x7F
    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]
    mask = await reader.readexactly(4) if masked else b""
    payload = bytearray(await reader.readexactly(length))
    if masked:
        for i in range(length):
            payload[i] ^= mask[i % 4]
    if opcode == 0x1:
        return payload.decode("utf-8", errors="ignore")
    return ""


async def handle_ws(reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    try:
        raw = await reader.readuntil(b"\r\n\r\n")
        headers = {}
        for line in raw.decode("utf-8", errors="ignore").split("\r\n")[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        key = headers.get("sec-websocket-key")
        if not key:
            writer.close()
            return
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        resp = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        )
        writer.write(resp.encode())
        await writer.drain()
        clients.add(writer)

        while True:
            msg = await read_ws_frame(reader)
            if msg is None:
                break
            if msg:
                frame = encode_ws_text(msg)
                dead = []
                for c in list(clients):
                    if c is not writer:
                        try:
                            c.write(frame)
                        except Exception:
                            dead.append(c)
                for c in dead:
                    clients.discard(c)
    except Exception:
        pass
    finally:
        clients.discard(writer)
        try:
            writer.close()
        except Exception:
            pass


def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


async def main():
    threading.Thread(target=start_http, daemon=True).start()
    server = await asyncio.start_server(handle_ws, "0.0.0.0", WS_PORT)
    ip = get_local_ip()
    print(f"Mobile UI: http://{ip}:{HTTP_PORT}/mobile.html")
    print(f"WebSocket: ws://{ip}:{WS_PORT}")
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
