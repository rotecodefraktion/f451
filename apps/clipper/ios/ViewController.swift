// Replaces the packager's view controller, see safari.mjs.
import SafariServices
import UIKit
import WebKit

class ViewController: UIViewController, WKNavigationDelegate {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.navigationDelegate = self
        // No white flash in dark mode before the guide is there.
        view.backgroundColor = .systemBackground
        webView.isOpaque = false
        webView.loadFileURL(
            Bundle.main.url(forResource: "Main", withExtension: "html")!,
            allowingReadAccessTo: Bundle.main.resourceURL!
        )
    }

    /// Only the guide itself is shown in the app; its links lead out of it.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, !url.isFileURL else { return .allow }
        if url.scheme == "settings" {
            openExtensionSettings()
        } else {
            await UIApplication.shared.open(url)
        }
        return .cancel
    }

    private func openExtensionSettings() {
        if #available(iOS 26.2, *) {
            let id = Bundle.main.bundleIdentifier! + ".Extension"
            SFSafariSettings.openExtensionsSettings(forIdentifiers: [id]) { error in
                if error != nil { self.openSettings() }
            }
        } else {
            openSettings()
        }
    }

    private func openSettings() {
        UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!)
    }
}
