import XCTest
final class DragTests: XCTestCase {
  let app = XCUIApplication()
  func drag(_ p: [[Double]]) { var e: NSError?; XCTAssertTrue(DZDrag(p.map { $0.map { NSNumber(value: $0) } }, &e), "\(String(describing: e))") }
  func open(_ name: String) -> (x: Double, top: Double, h: Double) {
    continueAfterFailure = true
    app.launchEnvironment["OUT"] = "/tmp/dz-out/\(name).json"; app.launch()
    let c = app.webViews.textViews.firstMatch; XCTAssertTrue(c.waitForExistence(timeout: 30))
    c.tap(); XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no keyboard")
    c.typeText("draft"); Thread.sleep(forTimeInterval: 0.8)
    return (Double(c.frame.midX), Double(c.frame.minY) - 14, Double(app.frame.height))
  }
  func finish(_ name: String) {
    Thread.sleep(forTimeInterval: 1.4)
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/dz-out/\(name).png"))
  }
  func run(_ v: String) { app.launchEnvironment["VARIANT"] = v; let g = open("diag-" + v); drag([[g.x, g.top - 180, 0], [g.x, g.top + 170, 0.8], [g.x, g.h - 4, 1.2]]); finish("diag-" + v) }
  func test1() { run("base-probe") }
  func test2() { run("ui-probe") }
  func test3() { run("ui") }
}
