// crop_rows JOBS.json : [{"src": sheet (webp/png), "x": px (optional), "y": px, "w": px, "h": px, "out": png}] -> one PNG per job (one animation row)
import Foundation
import ImageIO
import UniformTypeIdentifiers
let jobs = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [[String: Any]]
var cache = [String: CGImage](), failed = 0
for j in jobs {
  let src = j["src"] as! String
  if cache[src] == nil, let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: src) as CFURL, nil) { cache[src] = CGImageSourceCreateImageAtIndex(s, 0, nil) }
  guard let im = cache[src] else { print("skip", src); failed += 1; continue }
  let x = (j["x"] as? Int) ?? 0, w = min(j["w"] as! Int, im.width - x), y = j["y"] as! Int, h = min(j["h"] as! Int, im.height - y)
  guard h > 0, w > 0, let c = im.cropping(to: CGRect(x: x, y: y, width: w, height: h)) else { print("bad", src, y); failed += 1; continue }
  let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: j["out"] as! String) as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(d, c, nil); if !CGImageDestinationFinalize(d) { print("write failed", j["out"] as! String); failed += 1 }
  if cache.count > 1 { cache = cache.filter { $0.key == src } }   // sheets can be ~276 MB decoded: keep only the current one
}
if failed > 0 { print("crop_rows:", failed, "jobs failed"); exit(1) }
