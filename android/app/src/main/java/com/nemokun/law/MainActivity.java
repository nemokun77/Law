package com.nemokun.law;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.*;

import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialException;

import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final int INK = Color.rgb(5, 5, 5);
    private static final int MUTE = Color.rgb(107, 107, 115);
    private static final int SAVE_PDF = 1;

    private FirebaseAuth auth;
    private CredentialManager credentials;
    private String pendingBook;
    private LinearLayout messages;
    private ScrollView chatScroll;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        auth = FirebaseAuth.getInstance();
        credentials = CredentialManager.create(this);
        if (auth.getCurrentUser() == null) showLogin(); else showApp();
    }

    private void showLogin() {
        LinearLayout root = column();
        root.setPadding(dp(24), dp(24), dp(24), dp(32));
        LinearLayout hero = column();
        hero.setGravity(Gravity.CENTER);
        hero.addView(new Emblem(this), new LinearLayout.LayoutParams(dp(200), dp(200)));
        hero.addView(text("مرحباً بك في", 16, MUTE, true), spaced(32));
        TextView title = text("تطبيق قانوني", 36, INK, true);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        hero.addView(title);
        hero.addView(text("مساعدك الشخصي في كلية الحقوق", 15, MUTE, true));
        root.addView(hero, new LinearLayout.LayoutParams(-1, 0, 1));
        Button google = pill("المتابعة بحساب Google", true);
        google.setOnClickListener(v -> signIn());
        root.addView(google, new LinearLayout.LayoutParams(-1, dp(60)));
        setContentView(root);
    }

    private void signIn() {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(
                        getString(R.string.default_web_client_id)).build())
                .build();
        credentials.getCredentialAsync(this, request, new CancellationSignal(), getMainExecutor(),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override public void onResult(GetCredentialResponse response) {
                        Credential c = response.getCredential();
                        if (!(c instanceof CustomCredential) || !c.getType()
                                .equals(GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)) {
                            toast("نوع حساب غير مدعوم");
                            return;
                        }
                        String token = GoogleIdTokenCredential.createFrom(c.getData()).getIdToken();
                        auth.signInWithCredential(GoogleAuthProvider.getCredential(token, null))
                                .addOnSuccessListener(r -> showApp())
                                .addOnFailureListener(e -> toast("تعذر الدخول: " + e.getMessage()));
                    }

                    @Override public void onError(GetCredentialException e) {
                        toast("تعذر الدخول: " + e.getMessage());
                    }
                });
    }

    private void signOut() {
        auth.signOut();
        credentials.clearCredentialStateAsync(new ClearCredentialStateRequest(), new CancellationSignal(),
                getMainExecutor(), new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override public void onResult(Void v) { }
                    @Override public void onError(ClearCredentialException e) { }
                });
        showLogin();
    }

    private void showApp() {
        FirebaseUser user = auth.getCurrentUser();
        LinearLayout root = column();

        LinearLayout header = new LinearLayout(this);
        header.setPadding(dp(18), dp(12), dp(18), dp(8));
        header.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout names = column();
        TextView brand = text("قانوني", 22, INK, false);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        names.addView(brand);
        String name = user == null || user.getDisplayName() == null ? "" : user.getDisplayName();
        names.addView(text("أهلاً، " + name, 13, MUTE, false));
        header.addView(names, new LinearLayout.LayoutParams(0, -2, 1));
        Button out = pill("خروج", false);
        out.setOnClickListener(v -> signOut());
        header.addView(out);
        root.addView(header);

        FrameLayout content = new FrameLayout(this);
        View[] pages = {books(), chat(), exams()};
        for (View page : pages) content.addView(page);
        root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout nav = new LinearLayout(this);
        nav.setPadding(dp(6), dp(6), dp(6), dp(6));
        nav.setBackground(box(Color.WHITE, 40));
        String[] labels = {"📖\nالكتب", "✦\nالرئيسية", "📝\nالامتحانات"};
        TextView[] tabs = new TextView[3];
        for (int i = 0; i < 3; i++) {
            final int index = i;
            tabs[i] = text(labels[i], 12, MUTE, true);
            tabs[i].setPadding(0, dp(8), 0, dp(8));
            tabs[i].setOnClickListener(v -> select(index, pages, tabs));
            nav.addView(tabs[i], new LinearLayout.LayoutParams(0, -2, 1));
        }
        LinearLayout.LayoutParams navParams = new LinearLayout.LayoutParams(-1, -2);
        navParams.setMargins(dp(14), dp(6), dp(14), dp(14));
        root.addView(nav, navParams);
        setContentView(root);
        select(1, pages, tabs);
    }

    private void select(int index, View[] pages, TextView[] tabs) {
        for (int i = 0; i < pages.length; i++) {
            pages[i].setVisibility(i == index ? View.VISIBLE : View.GONE);
            tabs[i].setTextColor(i == index ? Color.WHITE : MUTE);
            tabs[i].setBackground(i == index ? box(INK, 32) : null);
        }
    }

    private View chat() {
        LinearLayout page = column();
        page.setPadding(dp(14), 0, dp(14), 0);
        chatScroll = new ScrollView(this);
        messages = column();
        messages.addView(new Emblem(this), new LinearLayout.LayoutParams(-1, dp(140)));
        addMessage("أهلاً بك! أنا مساعد قانوني التجريبي. ردودي معدّة مسبقاً وليست ذكاءً اصطناعياً حقيقياً بعد.", false);
        chatScroll.addView(messages);
        page.addView(chatScroll, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout bar = new LinearLayout(this);
        bar.setPadding(dp(5), dp(5), dp(5), dp(5));
        bar.setBackground(box(Color.WHITE, 40));
        EditText input = new EditText(this);
        input.setHint("اسأل قانوني...");
        input.setBackground(null);
        input.setPadding(dp(16), 0, dp(16), 0);
        bar.addView(input, new LinearLayout.LayoutParams(0, dp(44), 1));
        Button send = pill("إرسال", true);
        send.setOnClickListener(v -> {
            String q = input.getText().toString().trim();
            if (q.isEmpty()) return;
            input.setText("");
            addMessage(q, true);
            String answer = q.contains("امتحان") ? "افتح خانة الامتحانات وجرّب الاختبار."
                    : q.contains("كتاب") || q.contains("كتب") ? "ستجد الكتب المتاحة في خانة الكتب."
                    : "هذه نسخة تجريبية، ولا أستطيع الإجابة عن الأسئلة القانونية بعد.";
            messages.postDelayed(() -> addMessage(answer, false), 400);
        });
        bar.addView(send, new LinearLayout.LayoutParams(-2, dp(44)));
        page.addView(bar);
        return page;
    }

    private void addMessage(String value, boolean mine) {
        TextView bubble = text(value, 15, mine ? Color.WHITE : INK, false);
        bubble.setPadding(dp(16), dp(11), dp(16), dp(11));
        bubble.setBackground(box(mine ? INK : Color.WHITE, 22));
        bubble.setMaxWidth(dp(300));
        LinearLayout.LayoutParams p = spaced(10);
        p.width = -2;
        p.gravity = mine ? Gravity.END : Gravity.START;
        messages.addView(bubble, p);
        chatScroll.post(() -> chatScroll.fullScroll(View.FOCUS_DOWN));
    }

    private View books() {
        LinearLayout list = page("الكتب");
        try {
            int count = 0;
            for (String file : getAssets().list("books")) {
                if (!file.toLowerCase().endsWith(".pdf")) continue;
                count++;
                LinearLayout card = card(list);
                card.addView(text(file.substring(0, file.length() - 4), 17, INK, false));
                Button read = pill("قراءة", true);
                read.setOnClickListener(v -> read(file));
                card.addView(read, spaced(10));
                Button save = pill("تنزيل", false);
                save.setOnClickListener(v -> {
                    pendingBook = file;
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("application/pdf")
                            .putExtra(Intent.EXTRA_TITLE, file), SAVE_PDF);
                });
                card.addView(save, spaced(8));
            }
            if (count == 0) card(list).addView(text("لا توجد كتب بعد.", 15, MUTE, true));
        } catch (IOException e) {
            toast("تعذر تحميل الكتب");
        }
        return scroll(list);
    }

    private File copyBook(String file) throws IOException {
        File target = new File(getCacheDir(), "book.pdf");
        try (InputStream in = getAssets().open("books/" + file);
             OutputStream out = new FileOutputStream(target)) {
            copy(in, out);
        }
        return target;
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[8192];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
    }

    /** قارئ PDF داخل التطبيق، صفحة بصفحة */
    private void read(String file) {
        try {
            PdfRenderer pdf = new PdfRenderer(ParcelFileDescriptor.open(
                    copyBook(file), ParcelFileDescriptor.MODE_READ_ONLY));
            Dialog dialog = new Dialog(this, android.R.style.Theme_Material_Light_NoActionBar_Fullscreen);
            LinearLayout root = column();
            ImageView image = new ImageView(this);
            image.setAdjustViewBounds(true);
            ScrollView scroll = new ScrollView(this);
            scroll.addView(image);
            root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
            int[] current = {0};
            Button next = pill("التالي", true);
            Button previous = pill("السابق", false);
            Runnable render = () -> {
                try (PdfRenderer.Page p = pdf.openPage(current[0])) {
                    int width = getResources().getDisplayMetrics().widthPixels;
                    Bitmap bitmap = Bitmap.createBitmap(width,
                            width * p.getHeight() / p.getWidth(), Bitmap.Config.ARGB_8888);
                    bitmap.eraseColor(Color.WHITE);
                    p.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    image.setImageBitmap(bitmap);
                    scroll.scrollTo(0, 0);
                }
            };
            next.setOnClickListener(v -> {
                if (current[0] < pdf.getPageCount() - 1) { current[0]++; render.run(); }
            });
            previous.setOnClickListener(v -> {
                if (current[0] > 0) { current[0]--; render.run(); }
            });
            root.addView(next);
            root.addView(previous);
            dialog.setContentView(root);
            dialog.setOnDismissListener(d -> pdf.close());
            render.run();
            dialog.show();
        } catch (IOException e) {
            toast("تعذر فتح الكتاب");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SAVE_PDF || result != RESULT_OK || data == null || pendingBook == null) return;
        Uri uri = data.getData();
        try (InputStream in = getAssets().open("books/" + pendingBook);
             OutputStream out = getContentResolver().openOutputStream(uri)) {
            copy(in, out);
            toast("تم التنزيل");
        } catch (IOException e) {
            toast("تعذر التنزيل");
        }
    }

    private View exams() {
        LinearLayout list = page("الامتحانات");
        try (InputStream in = getAssets().open("exams.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            copy(in, bytes);
            JSONArray questions = new JSONArray(bytes.toString("UTF-8"));
            List<RadioGroup> groups = new ArrayList<>();
            List<Integer> answers = new ArrayList<>();
            for (int i = 0; i < questions.length(); i++) {
                JSONObject q = questions.getJSONObject(i);
                LinearLayout card = card(list);
                card.addView(text(q.getString("question"), 16, INK, false));
                RadioGroup group = new RadioGroup(this);
                JSONArray options = q.getJSONArray("options");
                for (int j = 0; j < options.length(); j++) {
                    RadioButton option = new RadioButton(this);
                    option.setId(j + 1);
                    option.setText(options.getString(j));
                    group.addView(option);
                }
                card.addView(group);
                groups.add(group);
                answers.add(q.getInt("answer") + 1);
            }
            Button check = pill("تصحيح", true);
            check.setOnClickListener(v -> {
                int score = 0;
                for (int i = 0; i < groups.size(); i++)
                    if (groups.get(i).getCheckedRadioButtonId() == answers.get(i)) score++;
                toast("نتيجتك: " + score + " من " + groups.size());
            });
            list.addView(check, spaced(8));
        } catch (Exception e) {
            toast("تعذر تحميل الامتحان");
        }
        return scroll(list);
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        return l;
    }

    private LinearLayout.LayoutParams spaced(int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(top);
        return p;
    }

    private TextView text(String value, int size, int color, boolean center) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.2f);
        if (center) t.setGravity(Gravity.CENTER);
        return t;
    }

    private GradientDrawable box(int fill, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radius));
        d.setStroke(dp(1), INK);
        return d;
    }

    private Button pill(String label, boolean dark) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(dark ? Color.WHITE : INK);
        b.setBackground(box(dark ? INK : Color.WHITE, 40));
        b.setStateListAnimator(null);
        b.setPadding(dp(18), 0, dp(18), 0);
        return b;
    }

    private LinearLayout page(String title) {
        LinearLayout l = column();
        l.setPadding(dp(18), 0, dp(18), dp(12));
        TextView t = text(title, 24, INK, false);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        l.addView(t);
        return l;
    }

    private LinearLayout card(LinearLayout parent) {
        LinearLayout c = column();
        c.setPadding(dp(18), dp(18), dp(18), dp(18));
        c.setBackground(box(Color.WHITE, 24));
        parent.addView(c, spaced(14));
        return c;
    }

    private ScrollView scroll(View child) {
        ScrollView s = new ScrollView(this);
        s.addView(child);
        return s;
    }

    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_LONG).show(); }
}
