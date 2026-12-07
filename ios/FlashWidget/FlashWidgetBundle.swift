//
//  FlashWidgetBundle.swift
//  FlashWidget
//
//  Created by Dread on 6/27/26.
//  Copyright © 2026 Galoy Inc. All rights reserved.
//

import WidgetKit
import SwiftUI

@main
struct FlashWidgetBundle: WidgetBundle {
  var body: some Widget {
    FlashWidget()
    if #available(iOS 16.2, *) {
      PaymentFlightWidget()
      UsdtFlightWidget()
    }
  }
}
