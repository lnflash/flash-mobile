import React, { useRef, useState } from "react"
import { View, ActivityIndicator } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { WebView, WebViewNavigation } from "react-native-webview"
import { makeStyles } from "@rneui/themed"

import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type IrisBrowserProps = {
  initialUrl?: string
}

const IrisBrowser = ({ initialUrl }: IrisBrowserProps) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const webViewRef = useRef<WebView>(null)
  const [currentUrl, setCurrentUrl] = useState(initialUrl || "https://iris.to")
  const [isLoading, setIsLoading] = useState(true)

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    setCurrentUrl(navState.url)
  }

  // CSS to customize iris.to to match Flash branding
  const injectedJavaScriptBeforeContentLoaded = `
    (function() {
      const style = document.createElement('style');
      style.innerHTML = \`
        header, footer, nav, [role="banner"], [role="contentinfo"] {
          display: none !important;
          visibility: hidden !important;
          height: 0 !important;
          overflow: hidden !important;
        }
        body { margin: 0 !important; padding: 0 !important; }
        main { margin-top: 0 !important; padding-top: 0 !important; }
      \`;
      document.documentElement.appendChild(style);
    })();
    true;
  `

  const customCSS = `
    (function() {
      // Add aggressive styles
      const style = document.createElement('style');
      style.id = 'flash-hide-chrome';
      style.innerHTML = \`
        header, footer, nav,
        [role="banner"], [role="contentinfo"],
        [class*="header"], [class*="Header"],
        [class*="footer"], [class*="Footer"],
        [class*="navbar"], [class*="Navbar"],
        [class*="nav"], [class*="Nav"] {
          display: none !important;
          visibility: hidden !important;
          height: 0 !important;
          max-height: 0 !important;
          overflow: hidden !important;
          opacity: 0 !important;
          pointer-events: none !important;
        }

        body, html {
          margin: 0 !important;
          padding: 0 !important;
        }

        main, [role="main"], #root, .app {
          margin-top: 0 !important;
          padding-top: 0 !important;
        }
      \`;

      if (!document.getElementById('flash-hide-chrome')) {
        document.head.appendChild(style);
      }

      // Function to hide elements
      function hideElements() {
        const selectors = [
          'header', 'footer', 'nav',
          '[role="banner"]', '[role="contentinfo"]',
          '[class*="header"]', '[class*="Header"]',
          '[class*="footer"]', '[class*="Footer"]',
          '[class*="navbar"]', '[class*="Navbar"]'
        ];

        selectors.forEach(selector => {
          try {
            const elements = document.querySelectorAll(selector);
            elements.forEach(el => {
              el.style.cssText = 'display: none !important; visibility: hidden !important; height: 0 !important; overflow: hidden !important;';
            });
          } catch(e) {}
        });
      }

      // MutationObserver to continuously hide elements
      const observer = new MutationObserver(function(mutations) {
        hideElements();
      });

      // Start observing
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true
        });
      }

      // Run immediately and repeatedly
      hideElements();
      setInterval(hideElements, 500);

      // Also run on these events
      window.addEventListener('load', hideElements);
      document.addEventListener('DOMContentLoaded', hideElements);
    })();
    true;
  `

  return (
    <SafeAreaView style={styles.container}>
      {/* The provider's page, framed by the app's own surface */}
      <Surface
        look={sg.list.surface}
        style={styles.frame}
        contentStyle={styles.frameContent}
      >
        <WebView
          ref={webViewRef}
          source={{ uri: currentUrl }}
          style={styles.webview}
          onNavigationStateChange={handleNavigationStateChange}
          onLoadStart={() => setIsLoading(true)}
          onLoadEnd={() => setIsLoading(false)}
          injectedJavaScriptBeforeContentLoaded={injectedJavaScriptBeforeContentLoaded}
          injectedJavaScript={customCSS}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          startInLoadingState={true}
          renderLoading={() => (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={sg.color.textMuted} />
            </View>
          )}
        />
      </Surface>

      {/* Loading Indicator: a quiet badge over the page, not a veil */}
      {isLoading && (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <Surface look={sg.headerButton} contentStyle={styles.loadingBadge}>
            <ActivityIndicator size="small" color={sg.headerIcon.color} />
          </Surface>
        </View>
      )}
    </SafeAreaView>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      flex: 1,
      backgroundColor: sg.color.page,
    },
    frame: {
      flex: 1,
      marginHorizontal: sg.space.sm,
      marginBottom: sg.space.sm,
    },
    frameContent: {
      flex: 1,
    },
    webview: {
      flex: 1,
      backgroundColor: sg.color.page,
    },
    loadingContainer: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: sg.color.page,
    },
    loadingOverlay: {
      position: "absolute",
      top: sg.space.page,
      left: 0,
      right: 0,
      alignItems: "center",
    },
    loadingBadge: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
  }
})

export default IrisBrowser
