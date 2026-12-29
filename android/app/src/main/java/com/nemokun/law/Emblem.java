package com.nemokun.law;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.view.View;

/** ميزان العدالة داخل حلقات متحركة */
class Emblem extends View {
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

    Emblem(Context c) { super(c); }

    @Override protected void onDraw(Canvas c) {
        float s = Math.min(getWidth(), getHeight()) / 180f;
        c.translate(getWidth() / 2f, getHeight() / 2f);
        c.scale(s, s);
        float angle = (System.currentTimeMillis() % 9000) / 25f;
        p.setStyle(Paint.Style.STROKE);
        for (int i = 0; i < 2; i++) {
            float r = 88 - i * 18;
            p.setStrokeWidth(1);
            p.setColor(0x22000000);
            c.drawCircle(0, 0, r, p);
            p.setColor(Color.BLACK);
            c.drawArc(-r, -r, r, r, i == 0 ? angle : -angle * 1.5f, 100, false, p);
        }
        p.setStyle(Paint.Style.FILL);
        c.drawCircle(0, 0, 52, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(2.5f);
        p.setColor(Color.WHITE);
        c.drawLine(0, -22, 0, 22, p);
        c.drawLine(-12, 22, 12, 22, p);
        c.drawLine(-19, -15, 19, -15, p);
        for (int side = -1; side <= 1; side += 2) {
            float x = 19 * side;
            c.drawLine(x, -15, x - 7, 2, p);
            c.drawLine(x, -15, x + 7, 2, p);
            c.drawLine(x - 7, 2, x + 7, 2, p);
        }
        postInvalidateDelayed(32);
    }
}
